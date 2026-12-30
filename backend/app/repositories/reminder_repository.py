from datetime import date, datetime
from uuid import UUID

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.reminder import Reminder


class ReminderRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def list_by_user(
        self,
        user_id: UUID,
        *,
        status: str | None = None,
        date_from: date | None = None,
        date_to: date | None = None,
    ) -> list[Reminder]:
        filters = [
            Reminder.user_id == user_id,
            Reminder.deleted_at.is_(None),
        ]
        if status is not None:
            filters.append(Reminder.status == status)
        if date_from is not None:
            filters.append(Reminder.due_date >= date_from)
        if date_to is not None:
            filters.append(Reminder.due_date <= date_to)
        stmt = (
            select(Reminder)
            .where(*filters)
            .order_by(Reminder.due_date.asc(), func.lower(Reminder.title).asc())
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

    async def list_for_calendar(
        self,
        user_id: UUID,
        *,
        range_start: date,
        range_end: date,
        include_completed: bool = False,
    ) -> list[Reminder]:
        in_range = and_(Reminder.due_date >= range_start, Reminder.due_date <= range_end)
        overdue_pending = and_(Reminder.due_date < range_start, Reminder.status == "pending")
        filters = [
            Reminder.user_id == user_id,
            Reminder.deleted_at.is_(None),
            or_(in_range, overdue_pending),
        ]
        if not include_completed:
            filters.append(Reminder.status == "pending")
        stmt = (
            select(Reminder)
            .where(*filters)
            .order_by(Reminder.due_date.asc(), func.lower(Reminder.title).asc())
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id_for_user(
        self, reminder_id: UUID, user_id: UUID
    ) -> Reminder | None:
        stmt = select(Reminder).where(
            Reminder.id == reminder_id,
            Reminder.user_id == user_id,
            Reminder.deleted_at.is_(None),
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def create(self, reminder: Reminder) -> Reminder:
        self._db.add(reminder)
        await self._db.flush()
        return reminder

    async def soft_delete(self, reminder: Reminder, deleted_at: datetime) -> None:
        reminder.deleted_at = deleted_at
        await self._db.flush()
