from collections.abc import Collection
from datetime import date, datetime
from decimal import Decimal
from uuid import uuid4

from sqlalchemy import Date, case, cast, func, select, true
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models.exchange_rate import ExchangeRate

SOURCE_PRIORITY = case(
    (ExchangeRate.source == "manual_admin", 1),
    (ExchangeRate.source == "bna_scraper", 2),
    (ExchangeRate.source == "dolarapi", 3),
    (ExchangeRate.source == "argentinadatos", 4),
    else_=5,
)


LATEST_FIRST = (
    ExchangeRate.rate_date.desc(),
    SOURCE_PRIORITY.asc(),
    ExchangeRate.fetched_at.desc(),
)


class ExchangeRateRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def upsert_rate(
        self,
        *,
        source: str,
        quote_kind: str,
        buy: Decimal,
        sell: Decimal,
        rate_date: date,
        fetched_at: datetime,
    ) -> ExchangeRate:
        stmt = (
            pg_insert(ExchangeRate)
            .values(
                id=uuid4(),
                source=source,
                quote_kind=quote_kind,
                buy=buy,
                sell=sell,
                rate_date=rate_date,
                fetched_at=fetched_at,
            )
            .on_conflict_do_update(
                constraint="uq_exchange_rates_source_kind_date",
                set_={
                    "buy": buy,
                    "sell": sell,
                    "fetched_at": fetched_at,
                },
            )
            .returning(ExchangeRate)
        )
        result = await self._db.execute(stmt)
        await self._db.flush()
        return result.scalar_one()

    async def get_latest_on_or_before(
        self,
        *,
        quote_kind: str,
        target_date: date,
    ) -> ExchangeRate | None:
        stmt = (
            select(ExchangeRate)
            .where(
                ExchangeRate.quote_kind == quote_kind,
                ExchangeRate.rate_date <= target_date,
            )
            .order_by(*LATEST_FIRST)
            .limit(1)
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_latest_by_date(
        self, *, quote_kind: str, target_dates: Collection[date]
    ) -> dict[date, ExchangeRate]:
        """`get_latest_on_or_before` for several dates at once; omits those without a rate."""
        if not target_dates:
            return {}
        target = func.unnest(
            cast(sorted(target_dates), ARRAY(Date))
        ).column_valued("target_date")
        latest = aliased(
            ExchangeRate,
            select(ExchangeRate)
            .where(ExchangeRate.quote_kind == quote_kind, ExchangeRate.rate_date <= target)
            .order_by(*LATEST_FIRST)
            .limit(1)
            .lateral("latest"),
        )
        rows = await self._db.execute(select(target, latest).join(latest, true()))
        return {row[0]: row[1] for row in rows.all()}

    async def list_paginated(
        self,
        *,
        page: int,
        page_size: int,
        date_from: date | None = None,
        date_to: date | None = None,
        quote_kind: str | None = None,
        source: str | None = None,
    ) -> tuple[list[ExchangeRate], int]:
        filters = []
        if date_from is not None:
            filters.append(ExchangeRate.rate_date >= date_from)
        if date_to is not None:
            filters.append(ExchangeRate.rate_date <= date_to)
        if quote_kind is not None:
            filters.append(ExchangeRate.quote_kind == quote_kind)
        if source is not None:
            filters.append(ExchangeRate.source == source)

        count_stmt = select(func.count(ExchangeRate.id)).where(*filters)
        total = int((await self._db.execute(count_stmt)).scalar_one())

        offset = (page - 1) * page_size
        items_stmt = (
            select(ExchangeRate)
            .where(*filters)
            .order_by(*LATEST_FIRST)
            .offset(offset)
            .limit(page_size)
        )
        items = list((await self._db.execute(items_stmt)).scalars().all())
        return items, total
