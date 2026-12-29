from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.charge_rule import ChargeRule


class ChargeRuleRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def list_by_user(self, user_id: UUID) -> list[ChargeRule]:
        stmt = (
            select(ChargeRule)
            .where(ChargeRule.user_id == user_id)
            .order_by(ChargeRule.sort_order.asc(), ChargeRule.name.asc())
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id_for_user(self, rule_id: UUID, user_id: UUID) -> ChargeRule | None:
        stmt = select(ChargeRule).where(
            ChargeRule.id == rule_id,
            ChargeRule.user_id == user_id,
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def create(self, rule: ChargeRule) -> ChargeRule:
        self._db.add(rule)
        await self._db.flush()
        return rule

    async def delete(self, rule: ChargeRule) -> None:
        await self._db.delete(rule)
        await self._db.flush()

    async def add_many(self, rules: list[ChargeRule]) -> None:
        self._db.add_all(rules)
        await self._db.flush()
