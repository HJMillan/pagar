from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.errors import AppError, ErrorCode
from app.core.money import ALLOWED_COLOR_TOKENS
from app.models.category import Category
from app.repositories.category_repository import CategoryRepository
from app.schemas.category import CategoryCreateRequest, CategoryUpdateRequest


def _validate_color_token(color_token: str) -> None:
    if color_token not in ALLOWED_COLOR_TOKENS:
        raise AppError(
            code=ErrorCode.COMMON_VALIDATION_ERROR,
            message="Token de color inválido. Usá un token de la paleta definida.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            details={"color_token": color_token},
        )


class CategoryService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._repo = CategoryRepository(db)

    async def list_categories(self, user_id: UUID) -> list[Category]:
        return await self._repo.list_by_user(user_id)

    async def get_category(self, category_id: UUID, user_id: UUID) -> Category:
        category = await self._repo.get_by_id_for_user(category_id, user_id)
        if category is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Categoría no encontrada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return category

    async def create_category(self, user_id: UUID, payload: CategoryCreateRequest) -> Category:
        _validate_color_token(payload.color_token)
        name = payload.name.strip()
        if await self._repo.exists_active_name(user_id, name):
            raise AppError(
                code=ErrorCode.COMMON_CONFLICT,
                message="Ya existe una categoría activa con ese nombre.",
                status_code=status.HTTP_409_CONFLICT,
            )
        category = Category(
            user_id=user_id,
            name=name,
            color_token=payload.color_token,
            icon=payload.icon.strip(),
        )
        await self._repo.create(category)
        await self._db.commit()
        await self._db.refresh(category)
        return category

    async def update_category(
        self, category_id: UUID, user_id: UUID, payload: CategoryUpdateRequest
    ) -> Category:
        category = await self.get_category(category_id, user_id)
        if payload.color_token is not None:
            _validate_color_token(payload.color_token)
            category.color_token = payload.color_token
        if payload.name is not None:
            name = payload.name.strip()
            if await self._repo.exists_active_name(user_id, name, exclude_id=category.id):
                raise AppError(
                    code=ErrorCode.COMMON_CONFLICT,
                    message="Ya existe una categoría activa con ese nombre.",
                    status_code=status.HTTP_409_CONFLICT,
                )
            category.name = name
        if payload.icon is not None:
            category.icon = payload.icon.strip()
        await self._db.commit()
        await self._db.refresh(category)
        return category

    async def delete_category(self, category_id: UUID, user_id: UUID) -> None:
        category = await self.get_category(category_id, user_id)
        await self._repo.soft_delete(category, utc_now())
        await self._db.commit()
