from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.errors import AppError, ErrorCode
from app.core.money import ALLOWED_COLOR_TOKENS
from app.models.tag import Tag
from app.repositories.tag_repository import TagRepository
from app.schemas.tag import TagCreateRequest, TagUpdateRequest


def _validate_color_token(color_token: str) -> None:
    if color_token not in ALLOWED_COLOR_TOKENS:
        raise AppError(
            code=ErrorCode.COMMON_VALIDATION_ERROR,
            message="Token de color inválido. Usá un token de la paleta definida.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            details={"color_token": color_token},
        )


class TagService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._repo = TagRepository(db)

    async def list_tags(self, user_id: UUID) -> list[Tag]:
        return await self._repo.list_by_user(user_id)

    async def get_tag(self, tag_id: UUID, user_id: UUID) -> Tag:
        tag = await self._repo.get_by_id_for_user(tag_id, user_id)
        if tag is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Etiqueta no encontrada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return tag

    async def create_tag(self, user_id: UUID, payload: TagCreateRequest) -> Tag:
        _validate_color_token(payload.color_token)
        name = payload.name.strip()
        if await self._repo.exists_active_name(user_id, name):
            raise AppError(
                code=ErrorCode.COMMON_CONFLICT,
                message="Ya existe una etiqueta activa con ese nombre.",
                status_code=status.HTTP_409_CONFLICT,
            )
        tag = Tag(
            user_id=user_id,
            name=name,
            color_token=payload.color_token,
            icon=payload.icon.strip() if payload.icon else None,
        )
        await self._repo.create(tag)
        await self._db.commit()
        await self._db.refresh(tag)
        return tag

    async def update_tag(self, tag_id: UUID, user_id: UUID, payload: TagUpdateRequest) -> Tag:
        tag = await self.get_tag(tag_id, user_id)
        if payload.color_token is not None:
            _validate_color_token(payload.color_token)
            tag.color_token = payload.color_token
        if payload.name is not None:
            name = payload.name.strip()
            if await self._repo.exists_active_name(user_id, name, exclude_id=tag.id):
                raise AppError(
                    code=ErrorCode.COMMON_CONFLICT,
                    message="Ya existe una etiqueta activa con ese nombre.",
                    status_code=status.HTTP_409_CONFLICT,
                )
            tag.name = name
        if payload.icon is not None:
            tag.icon = payload.icon.strip() or None
        await self._db.commit()
        await self._db.refresh(tag)
        return tag

    async def delete_tag(self, tag_id: UUID, user_id: UUID) -> None:
        tag = await self.get_tag(tag_id, user_id)
        await self._repo.soft_delete(tag, utc_now())
        await self._db.commit()
