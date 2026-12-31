from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.card import Card


class CardRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def list_by_user(
        self, user_id: UUID, *, include_deleted: bool = False
    ) -> list[Card]:
        filters = [Card.user_id == user_id]
        if not include_deleted:
            filters.append(Card.deleted_at.is_(None))
        stmt = select(Card).where(*filters).order_by(func.lower(Card.name).asc())
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id_for_user(
        self,
        card_id: UUID,
        user_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> Card | None:
        filters = [Card.id == card_id, Card.user_id == user_id]
        if not include_deleted:
            filters.append(Card.deleted_at.is_(None))
        stmt = select(Card).where(*filters)
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def exists_active_name(
        self,
        user_id: UUID,
        name: str,
        *,
        exclude_id: UUID | None = None,
    ) -> bool:
        filters = [
            Card.user_id == user_id,
            Card.deleted_at.is_(None),
            func.lower(Card.name) == name.strip().lower(),
        ]
        if exclude_id is not None:
            filters.append(Card.id != exclude_id)
        stmt = select(func.count(Card.id)).where(*filters)
        count = int((await self._db.execute(stmt)).scalar_one())
        return count > 0

    async def create(self, card: Card) -> Card:
        self._db.add(card)
        await self._db.flush()
        return card

    async def soft_delete(self, card: Card, deleted_at: datetime) -> None:
        card.deleted_at = deleted_at
        await self._db.flush()
