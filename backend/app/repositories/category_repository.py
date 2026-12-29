from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.category import Category


class CategoryRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def list_by_user(self, user_id: UUID) -> list[Category]:
        stmt = (
            select(Category)
            .where(Category.user_id == user_id, Category.deleted_at.is_(None))
            .order_by(func.lower(Category.name).asc())
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id_for_user(
        self, category_id: UUID, user_id: UUID, *, include_deleted: bool = False
    ) -> Category | None:
        stmt = select(Category).where(Category.id == category_id, Category.user_id == user_id)
        if not include_deleted:
            stmt = stmt.where(Category.deleted_at.is_(None))
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def exists_active_name(
        self, user_id: UUID, name: str, *, exclude_id: UUID | None = None
    ) -> bool:
        stmt = select(Category.id).where(
            Category.user_id == user_id,
            func.lower(Category.name) == name.strip().lower(),
            Category.deleted_at.is_(None),
        )
        if exclude_id is not None:
            stmt = stmt.where(Category.id != exclude_id)
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none() is not None

    async def create(self, category: Category) -> Category:
        self._db.add(category)
        await self._db.flush()
        return category

    async def add_many(self, categories: list[Category]) -> None:
        self._db.add_all(categories)
        await self._db.flush()

    async def soft_delete(self, category: Category, deleted_at: datetime) -> None:
        category.deleted_at = deleted_at
        await self._db.flush()
