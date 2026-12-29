from uuid import UUID

import jwt
from fastapi import Depends, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.errors import AppError, ErrorCode
from app.core.security import (
    ACCESS_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    CSRF_HEADER_NAME,
    decode_token,
    verify_csrf_token,
)
from app.models.user import User
from app.repositories.user_repository import UserRepository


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
    origin = request.headers.get("Origin")
    if origin and origin.rstrip("/") != settings.frontend_origin.rstrip("/"):
        raise AppError(
            code=ErrorCode.AUTH_CSRF_INVALID,
            message="Origen de solicitud no permitido.",
            status_code=status.HTTP_403_FORBIDDEN,
        )


async def verify_csrf(request: Request) -> None:
    """Validate Origin and double-submit CSRF token for cookie-authenticated mutations."""
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        return

    _validate_origin(request)
    cookie_token = request.cookies.get(CSRF_COOKIE_NAME)
    header_token = request.headers.get(CSRF_HEADER_NAME)
    if not verify_csrf_token(cookie_token, header_token):
        raise AppError(
            code=ErrorCode.AUTH_CSRF_INVALID,
            message="Token CSRF ausente o inválido.",
            status_code=status.HTTP_403_FORBIDDEN,
        )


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
