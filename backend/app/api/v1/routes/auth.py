from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import (
    _validate_origin,
    enforce_rate_limit,
    extract_client_ip,
    get_current_user,
    verify_cookie_csrf,
)
from app.core.security import (
    DEVICE_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    clear_auth_cookies,
    set_auth_cookies,
)
from app.models.user import User
from app.schemas.auth import (
    AuthConfigResponse,
    LoginRequest,
    MessageResponse,
    RegisterRequest,
    UserResponse,
)
from app.services.auth_service import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])


_login_ip_rate_limit = enforce_rate_limit(
    scope="auth_login_ip",
    max_requests_getter=lambda s: s.rate_limit_login_ip_max,
    window_seconds_getter=lambda s: s.rate_limit_login_ip_window_seconds,
    by_user=False,
)
_register_rate_limit = enforce_rate_limit(
    scope="auth_register",
    max_requests_getter=lambda s: s.rate_limit_register_max,
    window_seconds_getter=lambda s: s.rate_limit_register_window_seconds,
    by_user=False,
)


def _client_ip(request: Request) -> str:
    return extract_client_ip(request)


@router.get("/config", response_model=AuthConfigResponse, operation_id="getAuthConfig")
async def get_auth_config() -> AuthConfigResponse:
    settings = get_settings()
    return AuthConfigResponse(
        public_registration_enabled=settings.allow_public_registration,
        email_enabled=settings.email_enabled,
    )


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(_register_rate_limit)],
    operation_id="registerUser",
)
async def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> UserResponse:
    _validate_origin(request)
    settings = get_settings()
    service = AuthService(db, settings)
    user, tokens = await service.register_user(
        name=payload.name,
        email=str(payload.email),
        password=payload.password,
        province_code=payload.province_code,
        user_agent=request.headers.get("User-Agent"),
    )
    set_auth_cookies(
        response,
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        csrf_token=tokens.csrf_token,
        device_token=tokens.device_token,
        settings=settings,
    )
    return UserResponse.model_validate(user)


@router.post(
    "/login",
    response_model=UserResponse,
    dependencies=[Depends(_login_ip_rate_limit)],
    operation_id="loginUser",
)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> UserResponse:
    _validate_origin(request)
    settings = get_settings()
    service = AuthService(db, settings)
    user, tokens = await service.login_user(
        email=str(payload.email),
        password=payload.password,
        ip_address=_client_ip(request),
        device_token=request.cookies.get(DEVICE_COOKIE_NAME),
        user_agent=request.headers.get("User-Agent"),
    )
    set_auth_cookies(
        response,
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        csrf_token=tokens.csrf_token,
        device_token=tokens.device_token,
        settings=settings,
    )
    return UserResponse.model_validate(user)


@router.post(
    "/refresh",
    response_model=UserResponse,
    dependencies=[Depends(verify_cookie_csrf)],
    operation_id="refreshSession",
)
async def refresh(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> UserResponse:
    settings = get_settings()
    service = AuthService(db, settings)
    user, tokens = await service.refresh_session(
        raw_refresh_token=request.cookies.get(REFRESH_COOKIE_NAME),
        user_agent=request.headers.get("User-Agent"),
    )
    set_auth_cookies(
        response,
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        csrf_token=tokens.csrf_token,
        device_token=tokens.device_token,
        settings=settings,
    )
    return UserResponse.model_validate(user)


@router.post(
    "/logout",
    response_model=MessageResponse,
    dependencies=[Depends(verify_cookie_csrf)],
    operation_id="logoutUser",
)
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> MessageResponse:
    settings = get_settings()
    service = AuthService(db, settings)
    await service.logout_session(raw_refresh_token=request.cookies.get(REFRESH_COOKIE_NAME))
    clear_auth_cookies(response, settings)
    return MessageResponse(message="Sesión cerrada correctamente.")


@router.get("/me", response_model=UserResponse, operation_id="getCurrentUser")
async def me(
    current_user: User = Depends(get_current_user),  # noqa: B008
) -> UserResponse:
    return UserResponse.model_validate(current_user)
