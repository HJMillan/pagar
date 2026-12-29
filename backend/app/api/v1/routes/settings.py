from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, verify_csrf
from app.models.user import User, UserSettings
from app.schemas.settings import UpdateUserSettingsRequest, UserSettingsResponse
from app.services.settings_service import SettingsService

router = APIRouter(prefix="/settings", tags=["settings"])


def _to_response(user: User, settings_obj: UserSettings) -> UserSettingsResponse:
    return UserSettingsResponse(
        user_id=user.id,
        name=user.name,
        email=user.email,
        default_currency=settings_obj.default_currency,  # type: ignore[arg-type]
        default_quote_kind=settings_obj.default_quote_kind,  # type: ignore[arg-type]
        default_rate_side=settings_obj.default_rate_side,  # type: ignore[arg-type]
        province_code=settings_obj.province_code,
        theme=settings_obj.theme,  # type: ignore[arg-type]
        default_dashboard_view=settings_obj.default_dashboard_view,  # type: ignore[arg-type]
        updated_at=settings_obj.updated_at,
    )


@router.get("", response_model=UserSettingsResponse, operation_id="getUserSettings")
async def get_user_settings(
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> UserSettingsResponse:
    service = SettingsService(db)
    user, settings_obj = await service.get_settings(current_user)
    return _to_response(user, settings_obj)


@router.patch(
    "",
    response_model=UserSettingsResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="updateUserSettings",
)
async def update_user_settings(
    payload: UpdateUserSettingsRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> UserSettingsResponse:
    service = SettingsService(db)
    user, settings_obj = await service.update_settings(current_user, payload)
    return _to_response(user, settings_obj)
