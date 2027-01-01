from collections.abc import Callable
from datetime import timedelta
from urllib.parse import urlsplit
from uuid import UUID

import jwt
from fastapi import Depends, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.errors import AppError, ErrorCode
from app.core.security import (
    ACCESS_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    CSRF_HEADER_NAME,
    REFRESH_COOKIE_NAME,
    decode_token,
    extract_subject_from_token,
    verify_csrf_token,
)
from app.models.user import User
from app.repositories.auth_repository import AuthRepository
from app.repositories.user_repository import UserRepository


def extract_client_ip(request: Request, trusted_proxy_hops: int | None = None) -> str:
    """Resolve client IP from the trusted rightmost proxy hop to prevent XFF spoofing."""
    hops = (
        get_settings().trusted_proxy_hops
        if trusted_proxy_hops is None
        else trusted_proxy_hops
    )
    if hops > 0:
        forwarded = request.headers.get("X-Forwarded-For", "")
        parts = [part.strip() for part in forwarded.split(",") if part.strip()]
        if parts:
            index = max(0, len(parts) - hops)
            return parts[index][:45]
    if request.client and request.client.host:
        return request.client.host[:45]
    return "unknown"


def _extract_access_token(request: Request) -> tuple[str | None, bool]:
    """Return (token, from_cookie). Supports Bearer header for future mobile clients."""
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        return auth_header.removeprefix("Bearer ").strip(), False
    cookie_token = request.cookies.get(ACCESS_COOKIE_NAME)
    if cookie_token:
        return cookie_token, True
    return None, False


def _validate_origin(request: Request) -> None:
    settings = get_settings()
    allowed_origin = settings.frontend_origin.rstrip("/")
    origin = request.headers.get("Origin")
    if origin:
        if origin.rstrip("/") != allowed_origin:
            raise AppError(
                code=ErrorCode.AUTH_CSRF_INVALID,
                message="Origen de solicitud no permitido.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        return

    referer = request.headers.get("Referer")
    if referer:
        parsed = urlsplit(referer)
        referer_origin = f"{parsed.scheme}://{parsed.netloc}".rstrip("/")
        if not parsed.scheme or not parsed.netloc or referer_origin != allowed_origin:
            raise AppError(
                code=ErrorCode.AUTH_CSRF_INVALID,
                message="Origen de solicitud no permitido.",
                status_code=status.HTTP_403_FORBIDDEN,
            )


async def verify_cookie_csrf(request: Request) -> None:
    """Always validate Origin/Referer and user-bound HMAC CSRF token for cookie mutations."""
    _validate_origin(request)
    settings = get_settings()
    access_cookie = request.cookies.get(ACCESS_COOKIE_NAME)
    refresh_cookie = request.cookies.get(REFRESH_COOKIE_NAME)
    session_sub = (
        extract_subject_from_token(access_cookie, settings, allow_expired=False)
        or extract_subject_from_token(refresh_cookie, settings, allow_expired=False)
        or extract_subject_from_token(access_cookie, settings, allow_expired=True)
    )
    if session_sub is None:
        # The access cookie is gone after 15 minutes and the refresh one only reaches /auth:
        # there is no session to protect yet, and 401 tells the client to renew it.
        raise AppError(
            code=ErrorCode.AUTH_UNAUTHORIZED,
            message="No autenticado.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    cookie_token = request.cookies.get(CSRF_COOKIE_NAME)
    header_token = request.headers.get(CSRF_HEADER_NAME)
    if not verify_csrf_token(cookie_token, header_token, settings.csrf_secret, user_id=session_sub):
        raise AppError(
            code=ErrorCode.AUTH_CSRF_INVALID,
            message="Token CSRF ausente o inválido.",
            status_code=status.HTTP_403_FORBIDDEN,
        )


async def verify_csrf(request: Request) -> None:
    """Validate Origin and HMAC-signed double-submit CSRF token for cookie mutations."""
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        return

    await verify_cookie_csrf(request)


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> User:
    token, _ = _extract_access_token(request)
    if not token:
        raise AppError(
            code=ErrorCode.AUTH_UNAUTHORIZED,
            message="No autenticado.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    settings = get_settings()
    try:
        payload = decode_token(token, settings)
    except jwt.PyJWTError as exc:
        raise AppError(
            code=ErrorCode.AUTH_UNAUTHORIZED,
            message="Sesión inválida o expirada.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        ) from exc

    if payload.get("type") != "access":
        raise AppError(
            code=ErrorCode.AUTH_UNAUTHORIZED,
            message="Tipo de token inválido.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    raw_sub = payload.get("sub")
    if not isinstance(raw_sub, str):
        raise AppError(
            code=ErrorCode.AUTH_UNAUTHORIZED,
            message="Token inválido.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    try:
        user_id = UUID(raw_sub)
    except ValueError as exc:
        raise AppError(
            code=ErrorCode.AUTH_UNAUTHORIZED,
            message="Identificador de usuario inválido.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        ) from exc

    repo = UserRepository(db)
    user = await repo.get_by_id(user_id)
    if user is None or not user.is_active:
        raise AppError(
            code=ErrorCode.AUTH_UNAUTHORIZED,
            message="Usuario inactivo o inexistente.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    return user


async def require_admin(
    current_user: User = Depends(get_current_user),  # noqa: B008
) -> User:
    if current_user.role != "admin":
        raise AppError(
            code=ErrorCode.AUTH_FORBIDDEN,
            message="Se requieren permisos de administrador.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    return current_user


def _raise_if_rate_limited(
    *,
    hit_count: int,
    max_requests: int,
    window_started_at,
    window_seconds: int,
    now,
    scope: str,
) -> None:
    if hit_count > max_requests:
        expires_at = window_started_at + timedelta(seconds=window_seconds)
        retry_after_seconds = max(1, int((expires_at - now).total_seconds()))
        raise AppError(
            code=ErrorCode.AUTH_RATE_LIMITED,
            message="Demasiadas solicitudes. Intentá nuevamente en unos minutos.",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            details={"retry_after_seconds": retry_after_seconds, "scope": scope},
        )


def enforce_rate_limit(
    *,
    scope: str,
    max_requests_getter: Callable[[Settings], int],
    window_seconds_getter: Callable[[Settings], int],
    by_user: bool = True,
):
    """Create a FastAPI dependency enforcing PostgreSQL-backed rate limits."""
    if by_user:

        async def _user_limiter(
            current_user: User = Depends(get_current_user),  # noqa: B008
            db: AsyncSession = Depends(get_db),  # noqa: B008
        ) -> None:
            settings = get_settings()
            max_requests = max_requests_getter(settings)
            window_seconds = window_seconds_getter(settings)
            now = utc_now()
            bucket_key = f"{scope}:user:{current_user.id}"
            hit_count, started_at = await AuthRepository(db).consume_rate_limit(
                bucket_key,
                window_seconds=window_seconds,
                now=now,
            )
            _raise_if_rate_limited(
                hit_count=hit_count,
                max_requests=max_requests,
                window_started_at=started_at,
                window_seconds=window_seconds,
                now=now,
                scope=scope,
            )

        return _user_limiter

    async def _ip_limiter(
        request: Request,
        db: AsyncSession = Depends(get_db),  # noqa: B008
    ) -> None:
        settings = get_settings()
        max_requests = max_requests_getter(settings)
        window_seconds = window_seconds_getter(settings)
        now = utc_now()
        client_ip = extract_client_ip(request, settings.trusted_proxy_hops)
        bucket_key = f"{scope}:ip:{client_ip}"
        hit_count, started_at = await AuthRepository(db).consume_rate_limit(
            bucket_key,
            window_seconds=window_seconds,
            now=now,
        )
        _raise_if_rate_limited(
            hit_count=hit_count,
            max_requests=max_requests,
            window_started_at=started_at,
            window_seconds=window_seconds,
            now=now,
            scope=scope,
        )

    return _ip_limiter
