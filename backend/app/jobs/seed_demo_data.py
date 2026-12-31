"""Idempotent demo dataset seeder for pag.ar (Decimal + ROUND_HALF_UP only).

Usage:
    SEED_USER_EMAIL=demo@pag.ar uv run python -m app.jobs.seed_demo_data

SEED_USER_EMAIL is required so the seeder never writes into an arbitrary account.
Every row uses a deterministic UUIDv5 + ON CONFLICT DO NOTHING, so re-runs are safe.
"""

from __future__ import annotations

import asyncio
import os
import sys
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any
from uuid import UUID, uuid5

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory
from app.models.budget import Budget
from app.models.card import Card, CardStatement, InstallmentPlan
from app.models.category import Category
from app.models.charge_rule import ChargeRule
from app.models.exchange_rate import ExchangeRate
from app.models.expense import Expense, ExpenseCharge, ExpenseTag
from app.models.expense_template import ExpenseTemplate
from app.models.income import Income
from app.models.recurring_expense import RecurringExpense
from app.models.reminder import Reminder
from app.models.tag import Tag
from app.models.user import User

DEMO_NS = UUID("8b5a7a61-4f8f-4f9e-9a4e-1b2c3d4e5f60")
TWO_DEC = Decimal("0.01")
FOUR_DEC = Decimal("0.0001")
HUNDRED = Decimal("100")
ZERO = Decimal("0.00")
RATES_START = date(2026, 7, 1)
RATES_END = date(2026, 12, 30)
SEED_MONTHS = range(7, 13)
AR_HOLIDAYS = {
    date(2026, 7, 9),
    date(2026, 8, 17),
    date(2026, 10, 12),
    date(2026, 11, 23),
    date(2026, 12, 8),
    date(2026, 12, 25),
}
TAG_SPECS = (
    ("Esencial", "category-2"),
    ("Trabajo", "category-1"),
    ("Viaje", "category-6"),
    ("Ocio", "category-7"),
    ("Compartido", "category-3"),
    ("Deducible", "category-5"),
    ("Hogar", "category-9"),
    ("Urgente", "category-4"),
)
# slug, name, closing_day, due_day, color_token
CARD_SPECS = (
    ("visa", "Visa Galicia", 24, 5, "category-1"),
    ("mc", "Mastercard BBVA", 18, 2, "category-4"),
    ("amex", "Amex Santander", 27, 10, "category-5"),
)
STATEMENT_PERIODS = tuple((2026, m) for m in SEED_MONTHS) + tuple((2027, m) for m in range(1, 7))
PAID_AT = datetime(2026, 12, 10, 15, 0, tzinfo=UTC)
CLOSED_AT = datetime(2026, 12, 20, 15, 0, tzinfo=UTC)


@dataclass
class SeedContext:
    user_id: UUID
    rates: dict[date, Decimal]
    categories: dict[str, UUID] = field(default_factory=dict)
    tags: dict[str, UUID] = field(default_factory=dict)
    cards: dict[str, UUID] = field(default_factory=dict)
    rules: dict[str, ChargeRule] = field(default_factory=dict)
    statements: dict[tuple[str, int, int], UUID] = field(default_factory=dict)


def _d2(value: Decimal) -> Decimal:
    return value.quantize(TWO_DEC, rounding=ROUND_HALF_UP)


def _d4(value: Decimal) -> Decimal:
    return value.quantize(FOUR_DEC, rounding=ROUND_HALF_UP)


def _uid(key: str) -> UUID:
    return uuid5(DEMO_NS, key)


def _iter_business_days(start: date, end: date) -> list[date]:
    days: list[date] = []
    current = start
    while current <= end:
        if current.weekday() < 5 and current not in AR_HOLIDAYS:
            days.append(current)
        current += timedelta(days=1)
    return days


def _lookup_rate(rates_by_date: dict[date, Decimal], target: date) -> tuple[date, Decimal]:
    """Returns the latest available rate on or before `target` (BNA business-day fallback)."""
    current = target
    while current not in rates_by_date:
        current -= timedelta(days=1)
        if current < RATES_START:
            first = min(rates_by_date)
            return first, rates_by_date[first]
    return current, rates_by_date[current]


def _charge_amount(base_ars: Decimal, rule: ChargeRule | None) -> Decimal:
    if rule is None:
        return ZERO
    return _d2(base_ars * rule.percentage / HUNDRED)


def _statement_state(
    slug: str, year: int, month: int, closing: date, rates: dict[date, Decimal]
) -> dict[str, Any]:
    if (year, month) <= (2026, 11):
        rate = _lookup_rate(rates, closing)[1]
        return {
            "status": "paid",
            "official_exchange_rate": rate,
            "confirmed_at": PAID_AT,
            "paid_at": PAID_AT,
        }
    if slug == "mc" and (year, month) == (2026, 12):
        return {
            "status": "closed",
            "official_exchange_rate": Decimal("1655.0000"),
            "confirmed_at": CLOSED_AT,
            "paid_at": None,
        }
    return {"status": "open", "official_exchange_rate": None, "confirmed_at": None, "paid_at": None}


async def _insert(db: AsyncSession, model: type[Any], **values: Any) -> None:
    await db.execute(pg_insert(model).values(**values).on_conflict_do_nothing())


async def _ids_by_name(db: AsyncSession, model: type[Any], user_id: UUID) -> dict[str, UUID]:
    rows = await db.execute(
        select(model.name, model.id).where(model.user_id == user_id, model.deleted_at.is_(None))
    )
    return {name: row_id for name, row_id in rows.all()}


def _cat(ctx: SeedContext, *names: str) -> UUID | None:
    for name in names:
        if name in ctx.categories:
            return ctx.categories[name]
    return None


async def _seed_rates(db: AsyncSession) -> dict[date, Decimal]:
    business_days = _iter_business_days(RATES_START, RATES_END)
    total = Decimal(max(len(business_days) - 1, 1))
    start_sell = Decimal("1420.0000")
    end_sell = Decimal("1655.0000")
    rates_by_date: dict[date, Decimal] = {}
    rows: list[dict[str, Any]] = []
    for idx, day in enumerate(business_days):
        wave = Decimal((idx % 7) - 3) * Decimal("1.5000")
        sell = _d4(start_sell + (end_sell - start_sell) * Decimal(idx) / total + wave)
        divisa_sell = _d4(sell - Decimal("25.0000"))
        rates_by_date[day] = sell
        for kind, buy, sell_value in (
            ("billete", _d4(sell - Decimal("50.0000")), sell),
            ("divisa", _d4(divisa_sell - Decimal("9.0000")), divisa_sell),
        ):
            rows.append(
                {
                    "id": _uid(f"rate-{kind}-{day.isoformat()}"),
                    "source": "bna_scraper",
                    "quote_kind": kind,
                    "buy": buy,
                    "sell": sell_value,
                    "rate_date": day,
                }
            )
    stmt = (
        pg_insert(ExchangeRate)
        .values(rows)
        .on_conflict_do_nothing(index_elements=["source", "quote_kind", "rate_date"])
    )
    await db.execute(stmt)
    return rates_by_date


async def _seed_tags_and_cards(db: AsyncSession, ctx: SeedContext) -> None:
    uid = ctx.user_id
    for name, color in TAG_SPECS:
        await _insert(
            db, Tag, id=_uid(f"tag-{uid}-{name}"), user_id=uid, name=name, color_token=color
        )
    for slug, name, closing_day, due_day, color in CARD_SPECS:
        await _insert(
            db,
            Card,
            id=_uid(f"card-{uid}-{slug}"),
            user_id=uid,
            name=name,
            closing_day=closing_day,
            due_day=due_day,
            color_token=color,
        )
    ctx.tags = await _ids_by_name(db, Tag, uid)
    ctx.cards = await _ids_by_name(db, Card, uid)


async def _seed_statements(db: AsyncSession, ctx: SeedContext) -> None:
    uid = ctx.user_id
    slug_by_card: dict[UUID, str] = {}
    for slug, name, closing_day, due_day, _color in CARD_SPECS:
        card_id = ctx.cards[name]
        slug_by_card[card_id] = slug
        for year, month in STATEMENT_PERIODS:
            closing = date(year, month, min(closing_day, 28))
            due = date(year + 1, 1, due_day) if month == 12 else date(year, month + 1, due_day)
            await _insert(
                db,
                CardStatement,
                id=_uid(f"stmt-{uid}-{slug}-{year}-{month}"),
                user_id=uid,
                card_id=card_id,
                statement_year=year,
                statement_month=month,
                closing_date=closing,
                due_date=due,
                **_statement_state(slug, year, month, closing, ctx.rates),
            )
    rows = await db.execute(
        select(
            CardStatement.card_id,
            CardStatement.statement_year,
            CardStatement.statement_month,
            CardStatement.id,
        ).where(CardStatement.user_id == uid)
    )
    for card_id, year, month, stmt_id in rows.all():
        if card_id in slug_by_card:
            ctx.statements[(slug_by_card[card_id], year, month)] = stmt_id


async def _seed_installment_plan(db: AsyncSession, ctx: SeedContext) -> None:
    await _insert(
        db,
        InstallmentPlan,
        id=_uid(f"plan-{ctx.user_id}-thinkpad"),
        user_id=ctx.user_id,
        card_id=ctx.cards["Visa Galicia"],
        category_id=_cat(ctx, "Educación", "Otros"),
        concept="Notebook ThinkPad X1",
        purchase_date=date(2026, 6, 10),
        currency="ARS",
        input_mode="total",
        total_amount=Decimal("1800000.00"),
        installment_amount=Decimal("150000.00"),
        total_installments=12,
        starting_installment=5,
        first_statement_year=2026,
        first_statement_month=10,
        status="active",
    )


async def _seed_ars_month(db: AsyncSession, ctx: SeedContext, month: int) -> None:
    uid = ctx.user_id
    exp_id = _uid(f"exp-{uid}-super-{month}")
    amount = Decimal("145000.00")
    await _insert(
        db,
        Expense,
        id=exp_id,
        user_id=uid,
        category_id=_cat(ctx, "Alimentación"),
        concept=f"Supermercado Coto {month:02d}/2026",
        amount=amount,
        currency="ARS",
        payment_method="debit",
        expense_date=date(2026, month, 10),
        base_amount_ars=amount,
        charges_ars=ZERO,
        total_ars=amount,
        status="confirmed",
    )
    if "Esencial" in ctx.tags:
        await _insert(db, ExpenseTag, expense_id=exp_id, tag_id=ctx.tags["Esencial"])
    salary = Decimal("2450000.00")
    await _insert(
        db,
        Income,
        id=_uid(f"inc-{uid}-salary-{month}"),
        user_id=uid,
        concept=f"Sueldo {month:02d}/2026",
        source_type="salary",
        amount=salary,
        currency="ARS",
        income_date=date(2026, month, 3),
        amount_ars=salary,
    )


async def _seed_usd_month(db: AsyncSession, ctx: SeedContext, month: int) -> None:
    uid = ctx.user_id
    rate_date, rate = _lookup_rate(ctx.rates, date(2026, month, 15))
    usd_id = _uid(f"exp-{uid}-stream-{month}")
    usd_amount = Decimal("24.99")
    base_ars = _d2(usd_amount * rate)
    applied = [
        (key, rule, _charge_amount(base_ars, rule))
        for key, rule in (("rg", ctx.rules.get("RG_5617")), ("iva", ctx.rules.get("IVA_DIGITAL")))
        if rule is not None
    ]
    charges_sum = _d2(sum((amt for _k, _r, amt in applied), ZERO))
    await _insert(
        db,
        Expense,
        id=usd_id,
        user_id=uid,
        category_id=_cat(ctx, "Suscripciones"),
        card_id=ctx.cards["Visa Galicia"],
        statement_id=ctx.statements.get(("visa", 2026, month)),
        concept="Netflix + Spotify USD",
        amount=usd_amount,
        currency="USD",
        payment_method="credit_card",
        expense_origin="foreign_digital_service",
        usd_settlement="ars_card",
        expense_date=date(2026, month, 15),
        exchange_rate=rate,
        quote_kind="billete",
        rate_side="sell",
        rate_source="bna_scraper",
        rate_date=rate_date,
        is_manual_rate=False,
        base_amount_ars=base_ars,
        charges_ars=charges_sum,
        total_ars=_d2(base_ars + charges_sum),
        status="pending_confirmation" if month == 12 else "paid",
    )
    for key, rule, amount_ars in applied:
        await _insert(
            db,
            ExpenseCharge,
            id=_uid(f"chg-{uid}-{key}-{month}"),
            expense_id=usd_id,
            charge_rule_id=rule.id,
            name=rule.name,
            percentage=rule.percentage,
            calculation_base=rule.calculation_base,
            amount_ars=amount_ars,
        )


async def _seed_extras(db: AsyncSession, ctx: SeedContext) -> None:
    uid = ctx.user_id
    await _insert(
        db,
        ExpenseTemplate,
        id=_uid(f"tpl-{uid}-cafe"),
        user_id=uid,
        name="Café oficina",
        concept="Café de especialidad",
        amount=Decimal("4500.00"),
        currency="ARS",
        category_id=_cat(ctx, "Alimentación"),
        payment_method="debit",
        tag_ids=[],
    )
    await _insert(
        db,
        Budget,
        id=_uid(f"bud-{uid}-gen-2026-12"),
        user_id=uid,
        category_id=None,
        period_year=2026,
        period_month=12,
        limit_ars=Decimal("2200000.00"),
        alert_threshold_pct=Decimal("80.00"),
    )
    await _insert(
        db,
        RecurringExpense,
        id=_uid(f"rec-{uid}-fibra"),
        user_id=uid,
        category_id=_cat(ctx, "Servicios"),
        concept="Internet Fibra 300 Mb",
        kind="recurring",
        amount=Decimal("48500.00"),
        currency="ARS",
        payment_method="debit",
        frequency="monthly",
        start_date=date(2026, 7, 1),
        next_due_date=date(2027, 1, 3),
        auto_create=False,
        remind_days_before=5,
        active=True,
    )
    await _insert(
        db,
        Reminder,
        id=_uid(f"rem-{uid}-patente"),
        user_id=uid,
        category_id=_cat(ctx, "Transporte"),
        title="Pagar patente bimestral",
        due_date=date(2026, 12, 31),
        amount=Decimal("82000.00"),
        currency="ARS",
        remind_days_before=3,
        status="pending",
    )


async def seed_user(db: AsyncSession, user_id: UUID) -> SeedContext:
    """Seeds the demo dataset for `user_id` inside the given session (caller commits)."""
    ctx = SeedContext(user_id=user_id, rates=await _seed_rates(db))
    ctx.categories = await _ids_by_name(db, Category, user_id)
    rules = await db.execute(select(ChargeRule).where(ChargeRule.user_id == user_id))
    ctx.rules = {rule.code: rule for rule in rules.scalars()}
    await _seed_tags_and_cards(db, ctx)
    await _seed_statements(db, ctx)
    await _seed_installment_plan(db, ctx)
    for month in SEED_MONTHS:
        await _seed_ars_month(db, ctx, month)
        await _seed_usd_month(db, ctx, month)
    await _seed_extras(db, ctx)
    return ctx


async def _run() -> int:
    target_email = os.getenv("SEED_USER_EMAIL", "").strip().lower()
    if not target_email:
        print("Error: definí SEED_USER_EMAIL con el email del usuario a sembrar.")
        return 1
    async with async_session_factory() as db:
        query = select(User).where(User.is_active.is_(True), User.email == target_email)
        user = (await db.execute(query)).scalar_one_or_none()
        if user is None:
            print(f"Error: no existe un usuario activo con email {target_email}.")
            return 1
        await seed_user(db, user.id)
        await db.commit()
        print(f"Seed demo aplicado para usuario {user.id} ({user.email}).")
    return 0


def main() -> None:
    sys.exit(asyncio.run(_run()))


if __name__ == "__main__":
    main()
