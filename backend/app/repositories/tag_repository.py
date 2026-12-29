from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.tag import Tag


class TagRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def list_by_user(self, user_id: UUID) -> list[Tag]:
        stmt = (
            select(Tag)
            .where(Tag.user_id == user_id, Tag.deleted_at.is_(None))
            .order_by(func.lower(Tag.name).asc())
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id_for_user(
        self, tag_id: UUID, user_id: UUID, *, include_deleted: bool = False
    ) -> Tag | None:
        stmt = select(Tag).where(Tag.id == tag_id, Tag.user_id == user_id)
        if not include_deleted:
            stmt = stmt.where(Tag.deleted_at.is_(None))
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_many_by_ids_for_user(self, tag_ids: list[UUID], user_id: UUID) -> list[Tag]:
        if not tag_ids:
            return []
        stmt = select(Tag).where(
            Tag.user_id == user_id,
            Tag.id.in_(tag_ids),
            Tag.deleted_at.is_(None),
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

    async def exists_active_name(
        self, user_id: UUID, name: str, *, exclude_id: UUID | None = None
    ) -> bool:
        stmt = select(Tag.id).where(
            Tag.user_id == user_id,
            func.lower(Tag.name) == name.strip().lower(),
            Tag.deleted_at.is_(None),
        )
        if exclude_id is not None:
            stmt = stmt.where(Tag.id != exclude_id)
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none() is not None

    async def create(self, tag: Tag) -> Tag:
        self._db.add(tag)
        await self._db.flush()
        return tag

    async def soft_delete(self, tag: Tag, deleted_at: datetime) -> None:
        tag.deleted_at = deleted_at
        await self._db.flush()
