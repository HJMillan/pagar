from datetime import date
from decimal import Decimal
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.money import format_decimal_str, round_money, round_rate
from app.core.periods import period_bounds
from app.models.recurring_expense import RecurringExpense
from app.repositories.card_statement_repository import CardStatementRepository, StatementPeriod
from app.repositories.charge_rule_repository import ChargeRuleRepository
from app.repositories.exchange_rate_repository import ExchangeRateRepository
from app.repositories.expense_repository import ExpenseRepository
from app.repositories.user_repository import UserRepository
from app.schemas.analytics import MonthRemainingSummary
from app.services.card_calculator import add_months, compute_due_date, resolve_statement_period
from app.services.recurring_calculator import project_occurrences_in_range
from app.services.tax_calculator import calculate_expense_taxes

ZERO = Decimal("0.00")


class MonthRemainingService:
    """What is left of the month's income once everything paid in it is taken away (RN-19)."""

    def __init__(self, db: AsyncSession) -> None:
        self._expenses = ExpenseRepository(db)
        self._statements = CardStatementRepository(db)
        self._rates = ExchangeRateRepository(db)
        self._charge_rules = ChargeRuleRepository(db)
        self._users = UserRepository(db)

    async def get_summary(
        self,
        *,
        user_id: UUID,
        today: date,
        income_ars: Decimal,
        active_recurring: list[RecurringExpense],
    ) -> MonthRemainingSummary:
        month_start, month_end = period_bounds(today.year, today.month)
        paid_without_card = await self._expenses.sum_without_card(user_id, month_start, month_end)
        card_statements = await self._sum_statements_due(user_id, month_start, month_end)
        pending = await self._list_pending_recurring(
            user_id, active_recurring, month_start, month_end
        )
        pending_recurring, without_rate_count = await self._sum_recurring(user_id, pending, today)
        return MonthRemainingSummary(
            income_ars=format_decimal_str(income_ars),
            paid_without_card_ars=format_decimal_str(paid_without_card),
            card_statements_ars=format_decimal_str(card_statements),
            pending_recurring_ars=format_decimal_str(pending_recurring),
            remaining_ars=format_decimal_str(
                round_money(income_ars - paid_without_card - card_statements - pending_recurring)
            ),
            recurring_without_rate_count=without_rate_count,
        )

    async def _sum_statements_due(
        self, user_id: UUID, month_start: date, month_end: date
    ) -> Decimal:
        statement_ids = await self._statements.list_ids_due_between(
            user_id, month_start, month_end
        )
        totals = await self._expenses.get_totals_by_statement(statement_ids, user_id)
        # A statement in the person's favor has nothing to pay, but it does not give money either
        return sum((max(item.total_ars, ZERO) for item in totals.values()), ZERO)

    async def _list_pending_recurring(
        self,
        user_id: UUID,
        active_recurring: list[RecurringExpense],
        month_start: date,
        month_end: date,
    ) -> list[tuple[RecurringExpense, date]]:
        """List the cycles not registered yet that, once registered, are paid in the month."""
        # A statement due in the month can have purchases made since two months before
        first_year, first_month = add_months(month_start.year, month_start.month, -2)
        cycles = [
            (rule, due_date)
            for rule in active_recurring
            for due_date in project_occurrences_in_range(
                next_due_date=rule.next_due_date,
                frequency=rule.frequency,
                day_of_month=rule.day_of_month,
                end_date=rule.end_date,
                range_start=date(first_year, first_month, 1),
                range_end=month_end,
            )
        ]
        periods = {
            (rule.id, due_date): StatementPeriod(
                rule.card.id, *resolve_statement_period(due_date, rule.card.closing_day)
            )
            for rule, due_date in cycles
            if rule.card is not None
        }
        statements = (
            await self._statements.get_by_periods(user_id, set(periods.values()))
            if periods
            else {}
        )

        def paid_on(rule: RecurringExpense, due_date: date) -> date:
            if rule.card is None:
                return due_date
            period = periods[rule.id, due_date]
            if period in statements:
                return statements[period].due_date
            return compute_due_date(
                period.year, period.month, rule.card.closing_day, rule.card.due_day
            )

        return [
            (rule, due_date)
            for rule, due_date in cycles
            if month_start <= paid_on(rule, due_date) <= month_end
        ]

    async def _sum_recurring(
        self, user_id: UUID, pending: list[tuple[RecurringExpense, date]], today: date
    ) -> tuple[Decimal, int]:
        """Add up in pesos, with today's rate. Also count those left out for lack of a rate."""
        total = sum((rule.amount for rule, _ in pending if rule.currency == "ARS"), ZERO)
        in_usd = [(rule, due_date) for rule, due_date in pending if rule.currency == "USD"]
        if not in_usd:
            return total, 0
        settings = await self._users.get_settings_by_user_id(user_id)
        rate = await self._rates.get_latest_on_or_before(
            quote_kind=settings.default_quote_kind if settings else "billete", target_date=today
        )
        if rate is None:
            return total, len(in_usd)
        exchange_rate = round_rate(
            rate.buy if settings and settings.default_rate_side == "buy" else rate.sell
        )
        charge_rules = await self._charge_rules.list_by_user(user_id)
        for rule, due_date in in_usd:
            total += calculate_expense_taxes(
                amount=rule.amount,
                currency="USD",
                expense_date=due_date,
                rules=charge_rules,
                exchange_rate=exchange_rate,
                expense_origin=rule.expense_origin,
                usd_settlement=rule.usd_settlement,
            ).total_ars
        return total, 0
