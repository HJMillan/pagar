import hashlib
import hmac
import secrets
from datetime import timedelta
from typing import Any, Literal
from uuid import UUID, uuid4

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from fastapi import Response

from app.core.clock import utc_now
from app.core.config import Settings
from app.models.user import User

ACCESS_COOKIE_NAME = "access_token"
REFRESH_COOKIE_NAME = "refresh_token"
CSRF_COOKIE_NAME = "csrf_token"
DEVICE_COOKIE_NAME = "known_device"
CSRF_HEADER_NAME = "X-CSRF-Token"

JWT_ALGORITHM = "HS256"

_password_hasher = PasswordHasher()
DUMMY_PASSWORD_HASH: str = _password_hasher.hash("pagar-dummy-timing-shield-never-matches")


def hash_password(password: str) -> str:
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _password_hasher.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError, VerificationError):
        return False


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _sign_csrf_nonce(
    nonce: str, secret: str, user_id: UUID | str | None = None
) -> str:
    payload = f"{user_id}:{nonce}" if user_id is not None else nonce
    return hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()


def generate_csrf_token(secret: str, user_id: UUID | str | None = None) -> str:
    nonce = secrets.token_urlsafe(24)
    signature = _sign_csrf_nonce(nonce, secret, user_id=user_id)
    return f"{nonce}.{signature}"


def verify_csrf_token(
    cookie_token: str | None,
    header_token: str | None,
    secret: str,
    user_id: UUID | str | None = None,
) -> bool:
    if not cookie_token or not header_token:
        return False
    if not secrets.compare_digest(cookie_token, header_token):
        return False
    nonce, sep, signature = cookie_token.partition(".")
    if not nonce or sep != "." or not signature:
        return False
    expected_signature = _sign_csrf_nonce(nonce, secret, user_id=user_id)
    return secrets.compare_digest(signature, expected_signature)


def _create_jwt(
    *,
    subject: UUID,
    token_type: Literal["access", "refresh", "device", "password_reset", "email_verification"],
    expires_delta: timedelta,
    secret: str,
    role: str | None = None,
    fingerprint: str | None = None,
) -> tuple[str, dict[str, Any]]:
    now = utc_now()
    expires_at = now + expires_delta
    payload: dict[str, Any] = {
        "sub": str(subject),
        "type": token_type,
        "jti": uuid4().hex,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    if role is not None:
        payload["role"] = role
    if fingerprint is not None:
        payload["fp"] = fingerprint
    encoded = jwt.encode(payload, secret, algorithm=JWT_ALGORITHM)
    return encoded, {"expires_at": expires_at, "jti": payload["jti"]}


def create_access_token(user_id: UUID, role: str, settings: Settings) -> str:
    token, _ = _create_jwt(
        subject=user_id,
        token_type="access",  # noqa: S106
        expires_delta=timedelta(minutes=settings.access_token_expire_minutes),
        secret=settings.jwt_secret,
        role=role,
    )
    return token


def create_refresh_token(user_id: UUID, settings: Settings) -> tuple[str, Any]:
    return _create_jwt(
        subject=user_id,
        token_type="refresh",  # noqa: S106
        expires_delta=timedelta(days=settings.refresh_token_expire_days),
        secret=settings.jwt_secret,
    )


def create_device_token(user_id: UUID, settings: Settings) -> str:
    """Mark a browser where this user has signed in. It never grants access by itself."""
    token, _ = _create_jwt(
        subject=user_id,
        token_type="device",  # noqa: S106
        expires_delta=timedelta(days=settings.known_device_expire_days),
        secret=settings.jwt_secret,
    )
    return token


def fingerprint_password(password_hash: str, settings: Settings) -> str:
    """Identify a stored password, so that changing it cancels the links sent before."""
    return hmac.new(
        settings.jwt_secret.encode("utf-8"), password_hash.encode("utf-8"), hashlib.sha256
    ).hexdigest()


def create_password_reset_token(user: User, settings: Settings) -> str:
    token, _ = _create_jwt(
        subject=user.id,
        token_type="password_reset",  # noqa: S106
        expires_delta=timedelta(minutes=settings.password_reset_expire_minutes),
        secret=settings.jwt_secret,
        fingerprint=fingerprint_password(user.password_hash, settings),
    )
    return token


def create_email_verification_token(user: User, settings: Settings) -> str:
    token, _ = _create_jwt(
        subject=user.id,
        token_type="email_verification",  # noqa: S106
        expires_delta=timedelta(hours=settings.email_verification_expire_hours),
        secret=settings.jwt_secret,
    )
    return token


def is_known_device(token: str | None, user_id: UUID, settings: Settings) -> bool:
    if not token:
        return False
    try:
        payload = decode_token(token, settings)
    except jwt.PyJWTError:
        return False
    return payload.get("type") == "device" and payload.get("sub") == str(user_id)


def decode_token(token: str, settings: Settings) -> dict[str, Any]:
    return jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=[JWT_ALGORITHM],
        options={"verify_iat": False, "require": ["exp", "sub", "type", "jti"]},
    )


def extract_subject_from_token(
    token: str | None,
    settings: Settings,
    *,
    allow_expired: bool = False,
) -> str | None:
    if not token:
        return None
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[JWT_ALGORITHM],
            options={
                "verify_iat": False,
                "verify_exp": not allow_expired,
                "require": ["exp", "sub", "type", "jti"],
            },
        )
    except jwt.PyJWTError:
        return None
    raw_sub = payload.get("sub")
    if not isinstance(raw_sub, str):
        return None
    try:
        UUID(raw_sub)
    except ValueError:
        return None
    return raw_sub


def set_auth_cookies(
    response: Response,
    *,
    access_token: str,
    refresh_token: str,
    csrf_token: str,
    device_token: str,
    settings: Settings,
) -> None:
    is_secure = settings.is_cookie_secure
    refresh_max_age = settings.refresh_token_expire_days * 24 * 60 * 60
    access_max_age = settings.access_token_expire_minutes * 60

    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=access_token,
        max_age=access_max_age,
        httponly=True,
        samesite="lax",
        secure=is_secure,
        path="/",
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=refresh_max_age,
        httponly=True,
        samesite="lax",
        secure=is_secure,
        path="/api/v1/auth",
    )
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf_token,
        max_age=refresh_max_age,
        httponly=False,
        samesite="lax",
        secure=is_secure,
        path="/",
    )
    response.set_cookie(
        key=DEVICE_COOKIE_NAME,
        value=device_token,
        max_age=settings.known_device_expire_days * 24 * 60 * 60,
        httponly=True,
        samesite="lax",
        secure=is_secure,
        path="/api/v1/auth",
    )


def clear_auth_cookies(response: Response, settings: Settings) -> None:
    """Sign out. The device cookie stays: signing out does not make the browser unknown."""
    is_secure = settings.is_cookie_secure
    response.delete_cookie(key=ACCESS_COOKIE_NAME, path="/", secure=is_secure, samesite="lax")
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME, path="/api/v1/auth", secure=is_secure, samesite="lax"
    )
    response.delete_cookie(key=CSRF_COOKIE_NAME, path="/", secure=is_secure, samesite="lax")
