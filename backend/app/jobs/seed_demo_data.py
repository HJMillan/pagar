"""Idempotent demo dataset seeder for pag.ar (uses Decimal + ROUND_HALF_UP only).

Usage:
    uv run python -m app.jobs.seed_demo_data

Reads SEED_USER_EMAIL (optional). When omitted, seeds the first active user.
"""

from __future__ import annotations

import asyncio
import os
import sys
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID, uuid5

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert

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
AR_HOLIDAYS = {
    date(2026, 7, 9),
    date(2026, 8, 17),
    date(2026, 10, 12),
    date(2026, 11, 23),
    date(2026, 12, 8),
    date(2026, 12, 25),
}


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


async def _seed_rates(db) -> dict[date, Decimal]:
    business_days = _iter_business_days(date(2026, 7, 1), date(2026, 12, 30))
    total = max(len(business_days) - 1, 1)
    rates_by_date: dict[date, Decimal] = {}
    rows: list[dict[str, object]] = []
    start_sell = Decimal("1420.0000")
    end_sell = Decimal("1655.0000")

    for idx, day in enumerate(business_days):
        progress = Decimal(idx) / Decimal(total)
        wave = Decimal((idx % 7) - 3) * Decimal("1.5000")
        sell = _d4(start_sell + (end_sell - start_sell) * progress + wave)
        buy = _d4(sell - Decimal("50.0000"))
        divisa_sell = _d4(sell - Decimal("25.0000"))
        divisa_buy = _d4(divisa_sell - Decimal("9.0000"))
        rates_by_date[day] = sell
        rows.append(
            {
                "id": _uid(f"rate-billete-{day.isoformat()}"),
                "source": "bna_scraper",
                "quote_kind": "billete",
                "buy": buy,
                "sell": sell,
                "rate_date": day,
            }
        )
        rows.append(
            {
                "id": _uid(f"rate-divisa-{day.isoformat()}"),
                "source": "bna_scraper",
                "quote_kind": "divisa",
                "buy": divisa_buy,
                "sell": divisa_sell,
                "rate_date": day,
            }
        )

    stmt = pg_insert(ExchangeRate).values(rows).on_conflict_do_nothing(
        index_elements=["source", "quote_kind", "rate_date"]
    )
    await db.execute(stmt)
    return rates_by_date


def _lookup_rate(rates_by_date: dict[date, Decimal], target: date) -> tuple[date, Decimal]:
    current = target
    while current not in rates_by_date:
        current -= timedelta(days=1)
        if current < date(2026, 7, 1):
            return date(2026, 7, 1), rates_by_date[date(2026, 7, 1)]
    return current, rates_by_date[current]


async def _run() -> int:
    target_email = os.getenv("SEED_USER_EMAIL", "").strip().lower()
    async with async_session_factory() as db:
        query = select(User).where(User.is_active.is_(True))
        if target_email:
            query = query.where(User.email == target_email)
        user = (await db.execute(query.order_by(User.created_at.asc()).limit(1))).scalar_one_or_none()
        if not user:
            print("Error: no se encontró usuario activo para sembrar datos demo.")
            return 1

        rates = await _seed_rates(db)

        categories = {
            c.name: c
            for c in (
                await db.execute(
                    select(Category).where(
                        Category.user_id == user.id, Category.deleted_at.is_(None)
                    )
                )
            ).scalars()
        }
        rules = {
            r.code: r
            for r in (
                await db.execute(select(ChargeRule).where(ChargeRule.user_id == user.id))
            ).scalars()
        }

        tag_specs = [
            ("Esencial", "category-2"),
            ("Trabajo", "category-1"),
            ("Viaje", "category-6"),
            ("Ocio", "category-7"),
            ("Compartido", "category-3"),
            ("Deducible", "category-5"),
            ("Hogar", "category-9"),
            ("Urgente", "category-4"),
        ]
        for name, color in tag_specs:
            await db.execute(
                pg_insert(Tag)
                .values(id=_uid(f"tag-{user.id}-{name}"), user_id=user.id, name=name, color_token=color)
                .on_conflict_do_nothing()
            )
        tags = {
            t.name: t
            for t in (
                await db.execute(
                    select(Tag).where(Tag.user_id == user.id, Tag.deleted_at.is_(None))
                )
            ).scalars()
        }

        card_specs = [
            ("visa", "Visa Galicia", 24, 5, "category-1"),
            ("mc", "Mastercard BBVA", 18, 2, "category-4"),
            ("amex", "Amex Santander", 27, 10, "category-5"),
        ]
        for slug, name, closing_day, due_day, color in card_specs:
            await db.execute(
                pg_insert(Card)
                .values(
                    id=_uid(f"card-{user.id}-{slug}"),
                    user_id=user.id,
                    name=name,
                    closing_day=closing_day,
                    due_day=due_day,
                    color_token=color,
                )
                .on_conflict_do_nothing()
            )
        cards = {
            c.name: c
            for c in (
                await db.execute(
                    select(Card).where(Card.user_id == user.id, Card.deleted_at.is_(None))
                )
            ).scalars()
        }

        statement_map: dict[tuple[str, int, int], UUID] = {}
        paid_at = datetime(2026, 12, 10, 15, 0, tzinfo=UTC)
        for slug, name, closing_day, due_day, _color in card_specs:
            card_id = cards[name].id
            for year, month in (
                [(2026, m) for m in range(7, 13)] + [(2027, m) for m in range(1, 7)]
            ):
                due_year = year + 1 if month == 12 else year
                due_month = 1 if month == 12 else month + 1
                if (year, month) <= (2026, 11):
                    status = "paid"
                    rate_val: Decimal | None = _lookup_rate(rates, date(year, month, min(closing_day, 28)))[1]
                    confirmed_val: datetime | None = paid_at
                    paid_val: datetime | None = paid_at
                elif slug == "mc" and (year, month) == (2026, 12):
                    status = "closed"
                    rate_val = Decimal("1655.0000")
                    confirmed_val = datetime(2026, 12, 20, 15, 0, tzinfo=UTC)
                    paid_val = None
                else:
                    status = "open"
                    rate_val = None
                    confirmed_val = None
                    paid_val = None
                stmt_id = _uid(f"stmt-{user.id}-{slug}-{year}-{month}")
                statement_map[(slug, year, month)] = stmt_id
                await db.execute(
                    pg_insert(CardStatement)
                    .values(
                        id=stmt_id,
                        user_id=user.id,
                        card_id=card_id,
                        statement_year=year,
                        statement_month=month,
                        closing_date=date(year, month, min(closing_day, 28)),
                        due_date=date(due_year, due_month, due_day),
                        official_exchange_rate=rate_val,
                        status=status,
                        confirmed_at=confirmed_val,
                        paid_at=paid_val,
                    )
                    .on_conflict_do_nothing()
                )

        # Installment plan sample (in-progress ARS 5/12)
        plan_id = _uid(f"plan-{user.id}-thinkpad")
        await db.execute(
            pg_insert(InstallmentPlan)
            .values(
                id=plan_id,
                user_id=user.id,
                card_id=cards["Visa Galicia"].id,
                category_id=categories.get("Trabajo", categories.get("Otros")).id
                if categories
                else None,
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
            .on_conflict_do_nothing()
        )

        # Representative monthly expenses + USD charges + refunds
        for month in range(7, 13):
            r_date, r_val = _lookup_rate(rates, date(2026, month, 15))
            exp_id = _uid(f"exp-{user.id}-super-{month}")
            await db.execute(
                pg_insert(Expense)
                .values(
                    id=exp_id,
                    user_id=user.id,
                    category_id=categories["Alimentación"].id if "Alimentación" in categories else None,
                    concept=f"Supermercado Coto {month:02d}/2026",
                    amount=Decimal("145000.00"),
                    currency="ARS",
                    payment_method="debit",
                    expense_date=date(2026, month, 10),
                    base_amount_ars=Decimal("145000.00"),
                    charges_ars=Decimal("0.00"),
                    total_ars=Decimal("145000.00"),
                    status="confirmed",
                )
                .on_conflict_do_nothing()
            )
            if "Esencial" in tags:
                await db.execute(
                    pg_insert(ExpenseTag)
                    .values(expense_id=exp_id, tag_id=tags["Esencial"].id)
                    .on_conflict_do_nothing()
                )

            usd_id = _uid(f"exp-{user.id}-stream-{month}")
            usd_amount = Decimal("24.99")
            base_ars = _d2(usd_amount * r_val)
            rg_rule = rules.get("RG_5617")
            iva_rule = rules.get("IVA_DIGITAL")
            rg_amt = _d2(base_ars * rg_rule.percentage / Decimal("100")) if rg_rule else Decimal("0.00")
            iva_amt = _d2(base_ars * iva_rule.percentage / Decimal("100")) if iva_rule else Decimal("0.00")
            charges_sum = _d2(rg_amt + iva_amt)
            await db.execute(
                pg_insert(Expense)
                .values(
                    id=usd_id,
                    user_id=user.id,
                    category_id=categories["Suscripciones"].id if "Suscripciones" in categories else None,
                    card_id=cards["Visa Galicia"].id,
                    statement_id=statement_map[("visa", 2026, month)],
                    concept="Netflix + Spotify USD",
                    amount=usd_amount,
                    currency="USD",
                    payment_method="credit_card",
                    expense_origin="foreign_digital_service",
                    usd_settlement="ars_card",
                    expense_date=date(2026, month, 15),
                    exchange_rate=r_val,
                    quote_kind="billete",
                    rate_side="sell",
                    rate_source="bna_scraper",
                    rate_date=r_date,
                    is_manual_rate=False,
                    base_amount_ars=base_ars,
                    charges_ars=charges_sum,
                    total_ars=_d2(base_ars + charges_sum),
                    status="pending_confirmation" if month == 12 else "paid",
                )
                .on_conflict_do_nothing()
            )
            if rg_rule:
                await db.execute(
                    pg_insert(ExpenseCharge)
                    .values(
                        id=_uid(f"chg-{user.id}-rg-{month}"),
                        expense_id=usd_id,
                        charge_rule_id=rg_rule.id,
                        name=rg_rule.name,
                        percentage=rg_rule.percentage,
                        calculation_base=rg_rule.calculation_base,
                        amount_ars=rg_amt,
                    )
                    .on_conflict_do_nothing()
                )
            if iva_rule:
                await db.execute(
                    pg_insert(ExpenseCharge)
                    .values(
                        id=_uid(f"chg-{user.id}-iva-{month}"),
                        expense_id=usd_id,
                        charge_rule_id=iva_rule.id,
                        name=iva_rule.name,
                        percentage=iva_rule.percentage,
                        calculation_base=iva_rule.calculation_base,
                        amount_ars=iva_amt,
                    )
                    .on_conflict_do_nothing()
                )

            await db.execute(
                pg_insert(Income)
                .values(
                    id=_uid(f"inc-{user.id}-salary-{month}"),
                    user_id=user.id,
                    concept=f"Sueldo {month:02d}/2026",
                    source_type="salary",
                    amount=Decimal("2450000.00"),
                    currency="ARS",
                    income_date=date(2026, month, 3),
                    amount_ars=Decimal("2450000.00"),
                )
                .on_conflict_do_nothing()
            )

        await db.execute(
            pg_insert(ExpenseTemplate)
            .values(
                id=_uid(f"tpl-{user.id}-cafe"),
                user_id=user.id,
                name="Café oficina",
                concept="Café de especialidad",
                amount=Decimal("4500.00"),
                currency="ARS",
                category_id=categories["Alimentación"].id if "Alimentación" in categories else None,
                payment_method="debit",
                tag_ids=[],
            )
            .on_conflict_do_nothing()
        )
        await db.execute(
            pg_insert(Budget)
            .values(
                id=_uid(f"bud-{user.id}-gen-2026-12"),
                user_id=user.id,
                category_id=None,
                period_year=2026,
                period_month=12,
                limit_ars=Decimal("2200000.00"),
                alert_threshold_pct=Decimal("80.00"),
            )
            .on_conflict_do_nothing()
        )
        await db.execute(
            pg_insert(RecurringExpense)
            .values(
                id=_uid(f"rec-{user.id}-fibra"),
                user_id=user.id,
                category_id=categories["Servicios"].id if "Servicios" in categories else None,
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
            .on_conflict_do_nothing()
        )
        await db.execute(
            pg_insert(Reminder)
            .values(
                id=_uid(f"rem-{user.id}-patente"),
                user_id=user.id,
                category_id=categories["Transporte"].id if "Transporte" in categories else None,
                title="Pagar patente bimestral",
                due_date=date(2026, 12, 31),
                amount=Decimal("82000.00"),
                currency="ARS",
                remind_days_before=3,
                status="pending",
            )
            .on_conflict_do_nothing()
        )
        await db.commit()
        print(f"Seed demo aplicado para usuario {user.id} ({user.email}).")
    return 0


def main() -> None:
    sys.exit(asyncio.run(_run()))


if __name__ == "__main__":
    main()
