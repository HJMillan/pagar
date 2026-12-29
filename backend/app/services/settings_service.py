from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ErrorCode
from app.core.provinces import get_province
from app.models.user import User, UserSettings
from app.repositories.user_repository import UserRepository
from app.schemas.settings import UpdateUserSettingsRequest


class SettingsService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._users = UserRepository(db)

    async def get_settings(self, user: User) -> tuple[User, UserSettings]:
        settings = await self._users.get_settings_by_user_id(user.id)
        if settings is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="No se encontraron los ajustes del usuario.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return user, settings

    async def update_settings(
        self, user: User, payload: UpdateUserSettingsRequest
    ) -> tuple[User, UserSettings]:
        _, settings = await self.get_settings(user)

        if payload.province_code is not None and get_province(payload.province_code) is None:
            raise AppError(
                code=ErrorCode.COMMON_VALIDATION_ERROR,
                message="Código de provincia inválido.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                details={"province_code": payload.province_code},
            )

        if payload.name is not None:
            user.name = payload.name.strip()
        if payload.default_currency is not None:
            settings.default_currency = payload.default_currency
        if payload.default_quote_kind is not None:
            settings.default_quote_kind = payload.default_quote_kind
        if payload.default_rate_side is not None:
            settings.default_rate_side = payload.default_rate_side
        if payload.province_code is not None:
            settings.province_code = payload.province_code
        if payload.theme is not None:
            settings.theme = payload.theme
        if payload.default_dashboard_view is not None:
            settings.default_dashboard_view = payload.default_dashboard_view

        await self._db.commit()
        await self._db.refresh(user)
        await self._db.refresh(settings)
        return user, settings
