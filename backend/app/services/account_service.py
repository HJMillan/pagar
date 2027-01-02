import asyncio
import json
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

import jwt
from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.config import Settings
from app.core.errors import AppError, ErrorCode
from app.core.money import today_ar
from app.core.observability import capture_exception
from app.core.security import (
    decode_token,
    fingerprint_password,
    hash_password,
    hash_token,
    verify_password,
)
from app.core.threads import run_blocking
from app.integrations.email_sender import EmailSendError
from app.models.auth import RefreshToken
from app.models.user import User
from app.repositories.account_repository import AccountRepository
from app.repositories.auth_repository import ACCOUNT_WIDE_IP, AuthRepository
from app.repositories.user_repository import UserRepository
from app.schemas.auth import SessionResponse
from app.services.account_emails import AccountEmails

# Sending takes time: without a floor, a fast answer would tell that the email has no account
PASSWORD_RESET_MIN_SECONDS = 2.5


def _to_json_value(value: object) -> str:
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, Decimal | UUID):
        return str(value)
    raise TypeError(f"Unexpected type in the export: {type(value).__name__}")


class AccountService:
    """What a person does with their own account: password, email, sessions and data."""

    def __init__(self, db: AsyncSession, settings: Settings) -> None:
        self._db = db
        self._settings = settings
        self._users = UserRepository(db)
        self._auth = AuthRepository(db)
        self._account = AccountRepository(db)
        self._emails = AccountEmails(settings)

    # Password

    async def request_password_reset(self, email: str) -> None:
        """Send the link if the account exists. The caller is never told whether it does."""
        self._require_email()
        _, sent = await asyncio.gather(
            asyncio.sleep(PASSWORD_RESET_MIN_SECONDS),
            self._send_password_reset(email.lower().strip()),
            return_exceptions=True,
        )
        if isinstance(sent, EmailSendError):
            capture_exception(sent, tags={"email": "password_reset"})
        elif isinstance(sent, BaseException):
            raise sent

    async def _send_password_reset(self, email: str) -> None:
        # Nobody can fill a person's inbox by asking for the link again and again
        sent_count, _ = await self._auth.consume_rate_limit(
            f"password_reset_email:{hash_token(email)}",
            window_seconds=self._settings.rate_limit_account_email_window_seconds,
            now=utc_now(),
        )
        user = await self._users.get_by_email(email)
        await self._db.commit()  # Frees the connection while the message is sent
        if sent_count > self._settings.rate_limit_account_email_max:
            return
        if user is not None and user.is_active:
            await self._emails.send_password_reset(user)

    async def reset_password(self, *, token: str, new_password: str, ip_address: str) -> None:
        payload = self._read_link(token, "password_reset")
        user = await self._get_link_user(payload)
        if payload.get("fp") != fingerprint_password(user.password_hash, self._settings):
            raise self._invalid_link()
        now = utc_now()
        if not await self._replace_password(user, new_password):
            raise self._invalid_link()
        await self._auth.revoke_sessions(user.id, now)
        await self._auth.reset_login_attempt(user.email, ACCOUNT_WIDE_IP, now)
        await self._auth.reset_login_attempt(user.email, ip_address, now)
        # Whoever opened the link reads that inbox
        await self._users.set_email_verified(user.id, now)
        await self._db.commit()

    async def change_password(
        self,
        *,
        user: User,
        current_password: str,
        new_password: str,
        raw_refresh_token: str | None,
    ) -> None:
        """Change it and close every other session, in case someone else had entered."""
        await self._check_password(user, current_password)
        if not await self._replace_password(user, new_password):
            raise AppError(
                code=ErrorCode.COMMON_CONFLICT,
                message="Tu contraseña cambió recién desde otro dispositivo. Probá de nuevo.",
                status_code=status.HTTP_409_CONFLICT,
            )
        await self._auth.revoke_sessions(
            user.id, utc_now(), keep_hash=self._hash_or_none(raw_refresh_token)
        )
        await self._db.commit()

    async def _replace_password(self, user: User, new_password: str) -> bool:
        new_hash = await run_blocking(hash_password, new_password)
        return await self._users.replace_password(
            user.id, current_hash=user.password_hash, new_hash=new_hash
        )

    async def _check_password(self, user: User, password: str) -> None:
        if not await run_blocking(verify_password, password, user.password_hash):
            raise AppError(
                code=ErrorCode.AUTH_WRONG_PASSWORD,
                message="La contraseña actual no es correcta.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )

    # Email

    async def send_verification(self, user: User) -> None:
        self._require_email()
        if user.email_verified_at is not None:
            return
        await self._db.commit()  # Frees the connection while the message is sent
        try:
            await self._emails.send_verification(user)
        except EmailSendError as exc:
            capture_exception(exc, tags={"email": "verification"})
            raise AppError(
                code=ErrorCode.AUTH_EMAIL_FAILED,
                message="No pudimos enviar el email. Probá de nuevo en unos minutos.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

    async def verify_email(self, token: str) -> None:
        """Opening the link twice is fine: some inboxes visit it before the person does."""
        user = await self._get_link_user(self._read_link(token, "email_verification"))
        await self._users.set_email_verified(user.id, utc_now())
        await self._db.commit()

    def _require_email(self) -> None:
        if not self._settings.email_enabled:
            raise AppError(
                code=ErrorCode.AUTH_EMAIL_DISABLED,
                message="El envío de emails todavía no está disponible.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

    # Links

    @staticmethod
    def _invalid_link() -> AppError:
        return AppError(
            code=ErrorCode.AUTH_INVALID_LINK,
            message="El enlace venció o ya se usó. Pedí uno nuevo.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    def _read_link(self, token: str, token_type: str) -> dict:
        try:
            payload = decode_token(token, self._settings)
        except jwt.PyJWTError as exc:
            raise self._invalid_link() from exc
        if payload["type"] != token_type:
            raise self._invalid_link()
        return payload

    async def _get_link_user(self, payload: dict) -> User:
        user = await self._users.get_by_id(UUID(payload["sub"]))
        if user is None or not user.is_active:
            raise self._invalid_link()
        return user

    # Sessions

    @staticmethod
    def _hash_or_none(raw_refresh_token: str | None) -> str | None:
        return hash_token(raw_refresh_token) if raw_refresh_token else None

    async def list_sessions(
        self, user_id: UUID, raw_refresh_token: str | None
    ) -> list[SessionResponse]:
        current_hash = self._hash_or_none(raw_refresh_token)

        def to_response(session: RefreshToken) -> SessionResponse:
            return SessionResponse(
                id=session.id,
                user_agent=session.user_agent,
                last_active_at=session.created_at,
                is_current=session.token_hash == current_hash,
            )

        sessions = await self._auth.list_active_sessions(user_id, utc_now())
        return sorted(
            map(to_response, sessions),
            key=lambda item: (item.is_current, item.last_active_at),
            reverse=True,
        )

    async def close_session(self, user_id: UUID, session_id: UUID) -> None:
        closed = await self._auth.revoke_sessions(user_id, utc_now(), only_id=session_id)
        if not closed:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Esa sesión ya no está abierta.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        await self._db.commit()

    async def close_other_sessions(self, user_id: UUID, raw_refresh_token: str | None) -> int:
        closed = await self._auth.revoke_sessions(
            user_id, utc_now(), keep_hash=self._hash_or_none(raw_refresh_token)
        )
        await self._db.commit()
        return closed

    # Data

    async def export_data(self, user_id: UUID) -> tuple[bytes, str]:
        content = {
            "exported_at": utc_now(),
            **await self._account.read_all(user_id),
        }
        body = json.dumps(content, default=_to_json_value, ensure_ascii=False, indent=2)
        return body.encode("utf-8"), f"pagar_mis_datos_{today_ar().isoformat()}.json"

    async def delete_account(self, user: User, password: str) -> None:
        await self._check_password(user, password)
        if user.role == "admin" and await self._account.lock_active_admins() == [user.id]:
            raise AppError(
                code=ErrorCode.AUTH_LAST_ADMIN,
                message="Sos la única persona administradora. Creá otra antes de eliminar la tuya.",
                status_code=status.HTTP_409_CONFLICT,
            )
        await self._account.delete_all(user)
        await self._db.commit()
