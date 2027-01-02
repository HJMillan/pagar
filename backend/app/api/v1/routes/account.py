from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import (
    _validate_origin,
    enforce_rate_limit,
    extract_client_ip,
    get_current_user,
    verify_csrf,
)
from app.core.security import REFRESH_COOKIE_NAME, clear_auth_cookies
from app.models.user import User
from app.schemas.auth import (
    ChangePasswordRequest,
    ClosedSessionsResponse,
    DeleteAccountRequest,
    EmailVerificationConfirmRequest,
    MessageResponse,
    PasswordResetConfirmRequest,
    PasswordResetRequest,
    SessionResponse,
)
from app.services.account_service import AccountService

# Under /auth because the refresh cookie, which tells the current session, only reaches there
router = APIRouter(prefix="/auth", tags=["account"])

_link_rate_limit = enforce_rate_limit(
    scope="account_link_ip",
    max_requests_getter=lambda s: s.rate_limit_account_max,
    window_seconds_getter=lambda s: s.rate_limit_window_seconds,
    by_user=False,
)
_password_rate_limit = enforce_rate_limit(
    scope="account_password",
    max_requests_getter=lambda s: s.rate_limit_account_max,
    window_seconds_getter=lambda s: s.rate_limit_window_seconds,
)
_export_rate_limit = enforce_rate_limit(
    scope="account_export",
    max_requests_getter=lambda s: s.rate_limit_account_max,
    window_seconds_getter=lambda s: s.rate_limit_window_seconds,
)
_verification_rate_limit = enforce_rate_limit(
    scope="account_verification",
    max_requests_getter=lambda s: s.rate_limit_account_email_max,
    window_seconds_getter=lambda s: s.rate_limit_account_email_window_seconds,
)


def _get_service(db: AsyncSession = Depends(get_db)) -> AccountService:  # noqa: B008
    return AccountService(db, get_settings())


@router.post(
    "/password-reset",
    response_model=MessageResponse,
    dependencies=[Depends(_validate_origin), Depends(_link_rate_limit)],
    operation_id="requestPasswordReset",
)
async def request_password_reset(
    payload: PasswordResetRequest,
    service: AccountService = Depends(_get_service),  # noqa: B008
) -> MessageResponse:
    await service.request_password_reset(str(payload.email))
    return MessageResponse(
        message="Si hay una cuenta con ese email, te enviamos un enlace para cambiar la contraseña."
    )


@router.post(
    "/password-reset/confirm",
    response_model=MessageResponse,
    dependencies=[Depends(_validate_origin), Depends(_link_rate_limit)],
    operation_id="confirmPasswordReset",
)
async def confirm_password_reset(
    payload: PasswordResetConfirmRequest,
    request: Request,
    response: Response,
    service: AccountService = Depends(_get_service),  # noqa: B008
) -> MessageResponse:
    await service.reset_password(
        token=payload.token,
        new_password=payload.new_password,
        ip_address=extract_client_ip(request),
    )
    clear_auth_cookies(response, get_settings())
    return MessageResponse(message="Contraseña cambiada. Ya podés iniciar sesión.")


@router.put(
    "/password",
    response_model=MessageResponse,
    dependencies=[Depends(verify_csrf), Depends(_password_rate_limit)],
    operation_id="changePassword",
)
async def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user: User = Depends(get_current_user),  # noqa: B008
    service: AccountService = Depends(_get_service),  # noqa: B008
) -> MessageResponse:
    await service.change_password(
        user=current_user,
        current_password=payload.current_password,
        new_password=payload.new_password,
        raw_refresh_token=request.cookies.get(REFRESH_COOKIE_NAME),
    )
    return MessageResponse(message="Contraseña cambiada. Cerramos tus otras sesiones.")


@router.post(
    "/email-verification",
    response_model=MessageResponse,
    dependencies=[Depends(verify_csrf), Depends(_verification_rate_limit)],
    operation_id="sendEmailVerification",
)
async def send_email_verification(
    current_user: User = Depends(get_current_user),  # noqa: B008
    service: AccountService = Depends(_get_service),  # noqa: B008
) -> MessageResponse:
    await service.send_verification(current_user)
    return MessageResponse(message="Te enviamos un enlace para verificar tu email.")


@router.post(
    "/email-verification/confirm",
    response_model=MessageResponse,
    dependencies=[Depends(_validate_origin), Depends(_link_rate_limit)],
    operation_id="confirmEmailVerification",
)
async def confirm_email_verification(
    payload: EmailVerificationConfirmRequest,
    service: AccountService = Depends(_get_service),  # noqa: B008
) -> MessageResponse:
    await service.verify_email(payload.token)
    return MessageResponse(message="Email verificado.")


@router.get("/sessions", response_model=list[SessionResponse], operation_id="listSessions")
async def list_sessions(
    request: Request,
    current_user: User = Depends(get_current_user),  # noqa: B008
    service: AccountService = Depends(_get_service),  # noqa: B008
) -> list[SessionResponse]:
    return await service.list_sessions(current_user.id, request.cookies.get(REFRESH_COOKIE_NAME))


@router.delete(
    "/sessions",
    response_model=ClosedSessionsResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="closeOtherSessions",
)
async def close_other_sessions(
    request: Request,
    current_user: User = Depends(get_current_user),  # noqa: B008
    service: AccountService = Depends(_get_service),  # noqa: B008
) -> ClosedSessionsResponse:
    closed = await service.close_other_sessions(
        current_user.id, request.cookies.get(REFRESH_COOKIE_NAME)
    )
    return ClosedSessionsResponse(closed_count=closed)


@router.delete(
    "/sessions/{session_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
    operation_id="closeSession",
)
async def close_session(
    session_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    service: AccountService = Depends(_get_service),  # noqa: B008
) -> None:
    await service.close_session(current_user.id, session_id)


@router.get(
    "/account/export",
    response_class=Response,
    dependencies=[Depends(_export_rate_limit)],
    responses={
        200: {"content": {"application/json": {"schema": {"type": "string", "format": "binary"}}}}
    },
    operation_id="exportAccountData",
)
async def export_account_data(
    current_user: User = Depends(get_current_user),  # noqa: B008
    service: AccountService = Depends(_get_service),  # noqa: B008
) -> Response:
    content, filename = await service.export_data(current_user.id)
    return Response(
        content=content,
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post(
    "/account/delete",
    response_model=MessageResponse,
    dependencies=[Depends(verify_csrf), Depends(_password_rate_limit)],
    operation_id="deleteAccount",
)
async def delete_account(
    payload: DeleteAccountRequest,
    response: Response,
    current_user: User = Depends(get_current_user),  # noqa: B008
    service: AccountService = Depends(_get_service),  # noqa: B008
) -> MessageResponse:
    await service.delete_account(current_user, payload.password)
    clear_auth_cookies(response, get_settings())
    return MessageResponse(message="Eliminamos tu cuenta y todos tus datos.")
