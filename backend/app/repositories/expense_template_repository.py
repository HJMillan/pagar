from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.expense_template import ExpenseTemplate


class ExpenseTemplateRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def list_by_user(self, user_id: UUID) -> list[ExpenseTemplate]:
        stmt = (
            select(ExpenseTemplate)
            .where(ExpenseTemplate.user_id == user_id, ExpenseTemplate.deleted_at.is_(None))
            .order_by(func.lower(ExpenseTemplate.name).asc())
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id_for_user(
        self, template_id: UUID, user_id: UUID
    ) -> ExpenseTemplate | None:
        stmt = select(ExpenseTemplate).where(
            ExpenseTemplate.id == template_id,
            ExpenseTemplate.user_id == user_id,
            ExpenseTemplate.deleted_at.is_(None),
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def exists_active_name(
        self, user_id: UUID, name: str, *, exclude_id: UUID | None = None
    ) -> bool:
        stmt = select(ExpenseTemplate.id).where(
            ExpenseTemplate.user_id == user_id,
            func.lower(ExpenseTemplate.name) == name.strip().lower(),
            ExpenseTemplate.deleted_at.is_(None),
        )
        if exclude_id is not None:
            stmt = stmt.where(ExpenseTemplate.id != exclude_id)
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none() is not None

    async def create(self, template: ExpenseTemplate) -> ExpenseTemplate:
        self._db.add(template)
        await self._db.flush()
        return template

    async def soft_delete(self, template: ExpenseTemplate, deleted_at: datetime) -> None:
        template.deleted_at = deleted_at
        await self._db.flush()
