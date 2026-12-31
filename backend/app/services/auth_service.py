from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID

import jwt
from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.config import Settings
from app.core.errors import AppError, ErrorCode
from app.core.provinces import get_province
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    generate_csrf_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.core.seed_data import build_initial_categories, build_initial_charge_rules
from app.models.auth import LoginAttempt, RefreshToken
from app.models.user import User, UserSettings
from app.repositories.auth_repository import AuthRepository
from app.repositories.category_repository import CategoryRepository
from app.repositories.charge_rule_repository import ChargeRuleRepository
from app.repositories.user_repository import UserRepository


@dataclass(frozen=True)
class SessionTokens:
    access_token: str
    refresh_token: str
    csrf_token: str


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
            password_hash=hash_password(password),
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
        csrf_token = generate_csrf_token(self._settings.csrf_secret)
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

    async def _record_failed_attempt(self, email: str, ip_address: str) -> None:
        now = utc_now()
        attempt = await self._auth.get_login_attempt(email, ip_address)
        if attempt is None:
            attempt = LoginAttempt(
                email=email.lower().strip(),
                ip_address=ip_address,
                failed_count=1,
                locked_until=None,
                last_attempt_at=now,
            )
            await self._auth.add_login_attempt(attempt)
        else:
            if attempt.locked_until is not None and attempt.locked_until <= now:
                attempt.failed_count = 0
                attempt.locked_until = None
            attempt.failed_count += 1
            attempt.last_attempt_at = now

        if attempt.failed_count >= self._settings.login_max_attempts:
            attempt.locked_until = now + timedelta(minutes=self._settings.login_lock_minutes)

        await self._db.commit()

    async def login_user(
        self,
        *,
        email: str,
        password: str,
        ip_address: str,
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
        if user is None or not user.is_active or not verify_password(password, user.password_hash):
            await self._record_failed_attempt(normalized_email, ip_address)
            raise AppError(
                code=ErrorCode.AUTH_INVALID_CREDENTIALS,
                message="Email o contraseña incorrectos.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        await self._auth.reset_login_attempt(normalized_email, ip_address, now)
        tokens, _ = await self._issue_session(user, user_agent=user_agent)
        await self._db.commit()
        return user, tokens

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
        stored = await self._auth.get_refresh_token_by_hash(hash_token(raw_refresh_token))
        if stored is None:
            raise AppError(
                code=ErrorCode.AUTH_UNAUTHORIZED,
                message="Sesión no encontrada.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        if stored.revoked_at is not None:
            # Possible token reuse attack: revoke all active sessions for this user.
            await self._auth.revoke_all_active_tokens(stored.user_id, now)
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
