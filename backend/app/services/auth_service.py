from dataclasses import dataclass
from datetime import datetime, timedelta
from math import ceil
from uuid import UUID

import jwt
from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.config import Settings
from app.core.errors import AppError, ErrorCode
from app.core.provinces import get_province
from app.core.security import (
    DUMMY_PASSWORD_HASH,
    create_access_token,
    create_device_token,
    create_refresh_token,
    decode_token,
    generate_csrf_token,
    hash_password,
    hash_token,
    is_known_device,
    verify_password,
)
from app.core.seed_data import build_initial_categories, build_initial_charge_rules
from app.core.threads import run_blocking
from app.models.auth import RefreshToken
from app.models.user import User, UserSettings
from app.repositories.auth_repository import ACCOUNT_WIDE_IP, AuthRepository
from app.repositories.category_repository import CategoryRepository
from app.repositories.charge_rule_repository import ChargeRuleRepository
from app.repositories.user_repository import UserRepository
from app.services.account_emails import AccountEmails


def _describe_wait(wait: timedelta) -> str:
    seconds = max(1, ceil(wait.total_seconds()))
    if seconds < 60:
        return f"{seconds} segundo{'' if seconds == 1 else 's'}"
    minutes = ceil(seconds / 60)
    return f"{minutes} minuto{'' if minutes == 1 else 's'}"


@dataclass(frozen=True)
class SessionTokens:
    access_token: str
    refresh_token: str
    csrf_token: str
    device_token: str


class AuthService:
    def __init__(self, db: AsyncSession, settings: Settings) -> None:
        self._db = db
        self._settings = settings
        self._users = UserRepository(db)
        self._auth = AuthRepository(db)
        self._categories = CategoryRepository(db)
        self._charge_rules = ChargeRuleRepository(db)

    async def _create_user_with_defaults(
        self,
        *,
        name: str,
        email: str,
        password: str,
        role: str,
        province_code: str,
    ) -> User:
        normalized_email = email.lower().strip()
        if get_province(province_code) is None:
            raise AppError(
                code=ErrorCode.COMMON_VALIDATION_ERROR,
                message="Código de provincia inválido.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                details={"province_code": province_code},
            )

        existing = await self._users.get_by_email(normalized_email)
        if existing is not None:
            raise AppError(
                code=ErrorCode.COMMON_CONFLICT,
                message="Ya existe una cuenta registrada con ese email.",
                status_code=status.HTTP_409_CONFLICT,
            )

        user = User(
            name=name.strip(),
            email=normalized_email,
            password_hash=await run_blocking(hash_password, password),
            role=role,
            is_active=True,
        )
        await self._users.add_user(user)
        await self._users.add_settings(
            UserSettings(
                user_id=user.id,
                province_code=province_code,
            )
        )
        await self._categories.add_many(build_initial_categories(user.id))
        await self._charge_rules.add_many(build_initial_charge_rules(user.id, province_code))
        return user

    async def _issue_session(
        self,
        user: User,
        *,
        user_agent: str | None = None,
    ) -> tuple[SessionTokens, RefreshToken]:
        access_token = create_access_token(user.id, user.role, self._settings)
        refresh_token, meta = create_refresh_token(user.id, self._settings)
        csrf_token = generate_csrf_token(self._settings.csrf_secret, user_id=user.id)
        stored = RefreshToken(
            user_id=user.id,
            token_hash=hash_token(refresh_token),
            user_agent=(user_agent or "")[:255] or None,
            expires_at=meta["expires_at"],
        )
        await self._auth.add_refresh_token(stored)
        return (
            SessionTokens(
                access_token=access_token,
                refresh_token=refresh_token,
                csrf_token=csrf_token,
                device_token=create_device_token(user.id, self._settings),
            ),
            stored,
        )

    async def register_user(
        self,
        *,
        name: str,
        email: str,
        password: str,
        province_code: str,
        user_agent: str | None = None,
    ) -> tuple[User, SessionTokens]:
        if not self._settings.allow_public_registration:
            raise AppError(
                code=ErrorCode.AUTH_REGISTRATION_DISABLED,
                message="El registro público se encuentra deshabilitado.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        user = await self._create_user_with_defaults(
            name=name,
            email=email,
            password=password,
            role="user",
            province_code=province_code,
        )
        tokens, _ = await self._issue_session(user, user_agent=user_agent)
        await self._db.commit()
        await AccountEmails(self._settings).try_send_verification(user)
        return user, tokens

    async def create_admin_user(
        self,
        *,
        name: str,
        email: str,
        password: str,
        province_code: str = "AR-C",
    ) -> User:
        if len(password) < 8:
            raise AppError(
                code=ErrorCode.COMMON_VALIDATION_ERROR,
                message="La contraseña debe tener al menos 8 caracteres.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        user = await self._create_user_with_defaults(
            name=name,
            email=email,
            password=password,
            role="admin",
            province_code=province_code,
        )
        await self._db.commit()
        return user

    async def login_user(
        self,
        *,
        email: str,
        password: str,
        ip_address: str,
        device_token: str | None = None,
        user_agent: str | None = None,
    ) -> tuple[User, SessionTokens]:
        normalized_email = email.lower().strip()
        now = utc_now()

        attempt = await self._auth.get_login_attempt(normalized_email, ip_address)
        if attempt is not None and attempt.locked_until is not None and attempt.locked_until > now:
            raise AppError(
                code=ErrorCode.AUTH_RATE_LIMITED,
                message=(
                    "Cuenta bloqueada temporalmente por intentos fallidos. "
                    "Intentá nuevamente en unos minutos."
                ),
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                details={"locked_until": attempt.locked_until.isoformat()},
            )

        user = await self._users.get_by_email(normalized_email)
        known_device = user is not None and is_known_device(
            device_token, user.id, self._settings
        )
        if not known_device:
            await self._claim_account_attempt(normalized_email, now)

        if user is None or not user.is_active:
            await run_blocking(verify_password, password, DUMMY_PASSWORD_HASH)
            password_ok = False
        else:
            password_ok = await run_blocking(verify_password, password, user.password_hash)

        if user is None or not user.is_active or not password_ok:
            await self._auth.record_failed_login_attempt(
                email=normalized_email,
                ip_address=ip_address,
                max_attempts=self._settings.login_max_attempts,
                lock_minutes=self._settings.login_lock_minutes,
                now=now,
            )
            raise AppError(
                code=ErrorCode.AUTH_INVALID_CREDENTIALS,
                message="Email o contraseña incorrectos.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        await self._auth.reset_login_attempt(normalized_email, ip_address, now)
        if not known_device:
            await self._auth.reset_login_attempt(normalized_email, ACCOUNT_WIDE_IP, now)
        tokens, _ = await self._issue_session(user, user_agent=user_agent)
        await self._db.commit()
        return user, tokens

    async def _claim_account_attempt(self, email: str, now: datetime) -> None:
        """Count this attempt before checking the password, so parallel ones cannot all pass."""
        locked_until = await self._auth.claim_account_attempt(
            email=email,
            max_attempts=self._settings.login_max_attempts,
            delay_seconds=self._settings.login_account_delay_seconds,
            max_delay_seconds=self._settings.login_lock_minutes * 60,
            now=now,
        )
        if locked_until is None:
            return
        raise AppError(
            code=ErrorCode.AUTH_RATE_LIMITED,
            message=(
                "Hubo demasiados intentos fallidos en esta cuenta. "
                f"Probá de nuevo en {_describe_wait(locked_until - now)}, "
                "o desde un dispositivo donde ya hayas ingresado."
            ),
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            details={"locked_until": locked_until.isoformat()},
        )

    async def refresh_session(
        self,
        *,
        raw_refresh_token: str | None,
        user_agent: str | None = None,
    ) -> tuple[User, SessionTokens]:
        if not raw_refresh_token:
            raise AppError(
                code=ErrorCode.AUTH_UNAUTHORIZED,
                message="Refresh token ausente.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        try:
            payload = decode_token(raw_refresh_token, self._settings)
        except jwt.PyJWTError as exc:
            raise AppError(
                code=ErrorCode.AUTH_UNAUTHORIZED,
                message="Refresh token inválido o expirado.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            ) from exc

        if payload.get("type") != "refresh":
            raise AppError(
                code=ErrorCode.AUTH_UNAUTHORIZED,
                message="Tipo de token inválido.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        now = utc_now()
        stored = await self._auth.get_refresh_token_by_hash(
            hash_token(raw_refresh_token), for_update=True
        )
        if stored is None:
            raise AppError(
                code=ErrorCode.AUTH_UNAUTHORIZED,
                message="Sesión no encontrada.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        if stored.revoked_at is not None:
            # Possible token theft: close that session, not the user's other devices.
            await self._auth.revoke_renewed_tokens(stored, now)
            await self._db.commit()
            raise AppError(
                code=ErrorCode.AUTH_UNAUTHORIZED,
                message="La sesión fue revocada. Iniciá sesión nuevamente.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        if stored.expires_at <= now:
            stored.revoked_at = now
            await self._db.commit()
            raise AppError(
                code=ErrorCode.AUTH_UNAUTHORIZED,
                message="La sesión expiró. Iniciá sesión nuevamente.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        user = await self._users.get_by_id(UUID(str(stored.user_id)))
        if user is None or not user.is_active:
            stored.revoked_at = now
            await self._db.commit()
            raise AppError(
                code=ErrorCode.AUTH_UNAUTHORIZED,
                message="Usuario inactivo o inexistente.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        new_tokens, new_stored = await self._issue_session(user, user_agent=user_agent)
        stored.revoked_at = now
        stored.replaced_by_id = new_stored.id
        await self._db.commit()
        return user, new_tokens

    async def logout_session(self, *, raw_refresh_token: str | None) -> None:
        if raw_refresh_token:
            stored = await self._auth.get_refresh_token_by_hash(hash_token(raw_refresh_token))
            if stored is not None and stored.revoked_at is None:
                stored.revoked_at = utc_now()
                await self._db.commit()
