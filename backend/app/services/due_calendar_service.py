import calendar
from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.money import MONEY_QUANT, format_decimal_str, today_ar
from app.models.card import CardStatement
from app.models.recurring_expense import RecurringExpense
from app.repositories.card_repository import CardRepository
from app.repositories.card_statement_repository import CardStatementRepository
from app.repositories.expense_repository import ExpenseRepository
from app.repositories.recurring_repository import RecurringRepository
from app.repositories.reminder_repository import ReminderRepository
from app.schemas.expense import ExpenseCategorySummary
from app.schemas.recurring import (
    DueAlertsSummaryResponse,
    DueCalendarItem,
    DueCalendarResponse,
)
from app.services.card_calculator import compute_closing_date, compute_due_date
from app.services.card_statement_service import EMPTY_STATEMENT_TOTALS
from app.services.recurring_calculator import (
    compute_days_until,
    evaluate_due_status,
    project_occurrences_in_range,
)

DEFAULT_CARD_REMIND_DAYS = 5


def _shows_due_date(
    stmt: CardStatement, *, range_start: date, range_end: date, include_completed: bool
) -> bool:
    """Due dates in range, plus older ones still unpaid. Paid ones only when requested."""
    if stmt.status == "paid":
        return include_completed and range_start <= stmt.due_date <= range_end
    return stmt.due_date <= range_end


class DueCalendarService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._recurring = RecurringRepository(db)
        self._reminders = ReminderRepository(db)
        self._cards = CardRepository(db)
        self._statements = CardStatementRepository(db)
        self._expenses = ExpenseRepository(db)

    async def _collect_items_for_range(
        self,
        *,
        user_id: UUID,
        range_start: date,
        range_end: date,
        include_completed: bool,
        today: date,
        active_recurring: list[RecurringExpense] | None = None,
    ) -> list[DueCalendarItem]:
        items: list[DueCalendarItem] = []

        # 1. Active recurring expenses & subscriptions
        recurring_list = (
            await self._recurring.list_by_user(user_id, active=True)
            if active_recurring is None
            else active_recurring
        )
        for rec in recurring_list:
            occurrences = project_occurrences_in_range(
                next_due_date=rec.next_due_date,
                frequency=rec.frequency,
                day_of_month=rec.day_of_month,
                end_date=rec.end_date,
                range_start=range_start,
                range_end=range_end,
            )
            category_summary = (
                ExpenseCategorySummary(
                    id=rec.category.id,
                    name=rec.category.name,
                    color_token=rec.category.color_token,
                    icon=rec.category.icon,
                    is_deleted=rec.category.deleted_at is not None,
                )
                if rec.category is not None
                else None
            )
            source_type = (
                "subscription" if rec.kind == "subscription" else "recurring_expense"
            )
            for occ in occurrences:
                days_until = compute_days_until(occ, today)
                status = evaluate_due_status(
                    due_date=occ,
                    today=today,
                    remind_days_before=rec.remind_days_before,
                    is_completed=False,
                )
                items.append(
                    DueCalendarItem(
                        id=f"{source_type}:{rec.id}:{occ.isoformat()}",
                        source_type=source_type,  # type: ignore[arg-type]
                        entity_id=rec.id,
                        title=rec.concept,
                        due_date=occ,
                        amount=format_decimal_str(rec.amount, MONEY_QUANT),
                        currency=rec.currency,  # type: ignore[arg-type]
                        due_status=status,
                        days_until_due=days_until,
                        remind_days_before=rec.remind_days_before,
                        auto_create=rec.auto_create,
                        can_action=(occ == rec.next_due_date),
                        category=category_summary,
                        card_id=rec.card_id,
                        card_name=rec.card.name if rec.card is not None else None,
                        notes=rec.notes,
                    )
                )

        # 2. Credit card statements (closing & due dates) + projected dates for cards w/o stmt
        statements = await self._statements.list_for_user(user_id=user_id)
        due_statement_ids = {
            stmt.id
            for stmt in statements
            if _shows_due_date(
                stmt,
                range_start=range_start,
                range_end=range_end,
                include_completed=include_completed,
            )
        }
        statement_totals = await self._expenses.get_totals_by_statement(
            due_statement_ids, user_id
        )
        covered_closing_periods: set[tuple[UUID, int, int]] = set()
        covered_due_dates: set[tuple[UUID, date]] = set()

        for stmt in statements:
            covered_closing_periods.add(
                (stmt.card_id, stmt.closing_date.year, stmt.closing_date.month)
            )
            covered_due_dates.add((stmt.card_id, stmt.due_date))

            is_paid = stmt.status == "paid"
            if is_paid and not include_completed:
                continue

            if stmt.status == "open" and range_start <= stmt.closing_date <= range_end:
                items.append(
                    DueCalendarItem(
                        id=f"card_closing:{stmt.id}",
                        source_type="card_closing",
                        entity_id=stmt.id,
                        title=f"Cierre {stmt.card.name}",
                        due_date=stmt.closing_date,
                        amount=None,
                        currency=None,
                        due_status=evaluate_due_status(
                            due_date=stmt.closing_date,
                            today=today,
                            remind_days_before=DEFAULT_CARD_REMIND_DAYS,
                            is_completed=False,
                        ),
                        days_until_due=compute_days_until(stmt.closing_date, today),
                        remind_days_before=DEFAULT_CARD_REMIND_DAYS,
                        auto_create=False,
                        can_action=False,
                        category=None,
                        card_id=stmt.card_id,
                        card_name=stmt.card.name,
                        notes=None,
                    )
                )

            if stmt.id in due_statement_ids:
                total_ars = statement_totals.get(stmt.id, EMPTY_STATEMENT_TOTALS).total_ars
                items.append(
                    DueCalendarItem(
                        id=f"card_due:{stmt.id}",
                        source_type="card_due",
                        entity_id=stmt.id,
                        title=f"Vencimiento {stmt.card.name}",
                        due_date=stmt.due_date,
                        amount=(
                            format_decimal_str(total_ars, MONEY_QUANT)
                            if total_ars > Decimal("0.00")
                            else None
                        ),
                        currency="ARS" if total_ars > Decimal("0.00") else None,
                        due_status=evaluate_due_status(
                            due_date=stmt.due_date,
                            today=today,
                            remind_days_before=DEFAULT_CARD_REMIND_DAYS,
                            is_completed=is_paid,
                        ),
                        days_until_due=compute_days_until(stmt.due_date, today),
                        remind_days_before=DEFAULT_CARD_REMIND_DAYS,
                        auto_create=False,
                        can_action=False,
                        category=None,
                        card_id=stmt.card_id,
                        card_name=stmt.card.name,
                        notes=None,
                    )
                )

        # Projected dates for active cards without a statement record in range
        months_in_range: list[tuple[int, int]] = []
        cursor_year, cursor_month = range_start.year, range_start.month
        while (cursor_year, cursor_month) <= (range_end.year, range_end.month):
            months_in_range.append((cursor_year, cursor_month))
            if cursor_month == 12:
                cursor_year, cursor_month = cursor_year + 1, 1
            else:
                cursor_month += 1

        # Include previous month for card_due projection (e.g. closing Nov 20 -> due Dec 5)
        first_y, first_m = months_in_range[0]
        prev_period = (first_y - 1, 12) if first_m == 1 else (first_y, first_m - 1)
        due_projection_periods = [prev_period, *months_in_range]

        active_cards = await self._cards.list_by_user(user_id)
        for card in active_cards:
            for p_year, p_month in months_in_range:
                closing_dt = compute_closing_date(p_year, p_month, card.closing_day)
                if (
                    range_start <= closing_dt <= range_end
                    and (card.id, p_year, p_month) not in covered_closing_periods
                ):
                    items.append(
                        DueCalendarItem(
                            id=f"card_closing_proj:{card.id}:{closing_dt.isoformat()}",
                            source_type="card_closing",
                            entity_id=card.id,
                            title=f"Cierre {card.name}",
                            due_date=closing_dt,
                            amount=None,
                            currency=None,
                            due_status=evaluate_due_status(
                                due_date=closing_dt,
                                today=today,
                                remind_days_before=DEFAULT_CARD_REMIND_DAYS,
                                is_completed=False,
                            ),
                            days_until_due=compute_days_until(closing_dt, today),
                            remind_days_before=DEFAULT_CARD_REMIND_DAYS,
                            auto_create=False,
                            can_action=False,
                            category=None,
                            card_id=card.id,
                            card_name=card.name,
                            notes="Fecha estimada según cierre de tarjeta.",
                        )
                    )
            for p_year, p_month in due_projection_periods:
                due_dt = compute_due_date(p_year, p_month, card.closing_day, card.due_day)
                if (
                    range_start <= due_dt <= range_end
                    and (card.id, due_dt) not in covered_due_dates
                ):
                    covered_due_dates.add((card.id, due_dt))
                    items.append(
                        DueCalendarItem(
                            id=f"card_due_proj:{card.id}:{due_dt.isoformat()}",
                            source_type="card_due",
                            entity_id=card.id,
                            title=f"Vencimiento {card.name}",
                            due_date=due_dt,
                            amount=None,
                            currency=None,
                            due_status=evaluate_due_status(
                                due_date=due_dt,
                                today=today,
                                remind_days_before=DEFAULT_CARD_REMIND_DAYS,
                                is_completed=False,
                            ),
                            days_until_due=compute_days_until(due_dt, today),
                            remind_days_before=DEFAULT_CARD_REMIND_DAYS,
                            auto_create=False,
                            can_action=False,
                            category=None,
                            card_id=card.id,
                            card_name=card.name,
                            notes="Fecha estimada según vencimiento de tarjeta.",
                        )
                    )

        # 3. Manual reminders
        reminders = await self._reminders.list_for_calendar(
            user_id,
            range_start=range_start,
            range_end=range_end,
            include_completed=include_completed,
        )
        for rem in reminders:
            category_summary = (
                ExpenseCategorySummary(
                    id=rem.category.id,
                    name=rem.category.name,
                    color_token=rem.category.color_token,
                    icon=rem.category.icon,
                    is_deleted=rem.category.deleted_at is not None,
                )
                if rem.category is not None
                else None
            )
            is_done = rem.status in ("completed", "dismissed")
            items.append(
                DueCalendarItem(
                    id=f"reminder:{rem.id}",
                    source_type="reminder",
                    entity_id=rem.id,
                    title=rem.title,
                    due_date=rem.due_date,
                    amount=(
                        format_decimal_str(rem.amount, MONEY_QUANT)
                        if rem.amount is not None
                        else None
                    ),
                    currency=rem.currency if rem.amount is not None else None,  # type: ignore[arg-type]
                    due_status=evaluate_due_status(
                        due_date=rem.due_date,
                        today=today,
                        remind_days_before=rem.remind_days_before,
                        is_completed=is_done,
                    ),
                    days_until_due=compute_days_until(rem.due_date, today),
                    remind_days_before=rem.remind_days_before,
                    auto_create=False,
                    can_action=True,
                    category=category_summary,
                    card_id=None,
                    card_name=None,
                    notes=rem.notes,
                )
            )

        items.sort(key=lambda it: (it.due_date, it.source_type, it.title.lower()))
        return items

    async def get_calendar(
        self,
        *,
        user_id: UUID,
        year: int | None = None,
        month: int | None = None,
        include_completed: bool = False,
    ) -> DueCalendarResponse:
        today = today_ar()
        target_year = year or today.year
        target_month = month or today.month
        last_day = calendar.monthrange(target_year, target_month)[1]
        range_start = date(target_year, target_month, 1)
        range_end = date(target_year, target_month, last_day)

        items = await self._collect_items_for_range(
            user_id=user_id,
            range_start=range_start,
            range_end=range_end,
            include_completed=include_completed,
            today=today,
        )

        overdue_count = sum(1 for it in items if it.due_status == "overdue")
        due_today_count = sum(1 for it in items if it.due_status == "due_today")
        due_soon_count = sum(1 for it in items if it.due_status == "due_soon")

        return DueCalendarResponse(
            year=target_year,
            month=target_month,
            overdue_count=overdue_count,
            due_today_count=due_today_count,
            due_soon_count=due_soon_count,
            alert_count=overdue_count + due_today_count + due_soon_count,
            total_count=len(items),
            items=items,
        )

    async def get_alerts_summary(
        self,
        *,
        user_id: UUID,
        limit: int = 6,
        active_recurring: list[RecurringExpense] | None = None,
    ) -> DueAlertsSummaryResponse:
        """Pass `active_recurring` when it is already loaded, so it is not queried again."""
        today = today_ar()
        range_start = date(today.year, today.month, 1)
        # Look ahead 60 days so early next-month items within remind_days_before are never missed
        range_end = today + timedelta(days=60)
        items = await self._collect_items_for_range(
            user_id=user_id,
            range_start=range_start,
            range_end=range_end,
            include_completed=False,
            today=today,
            active_recurring=active_recurring,
        )
        alert_items = [
            it for it in items if it.due_status in ("overdue", "due_today", "due_soon")
        ]
        overdue_count = sum(1 for it in alert_items if it.due_status == "overdue")
        due_today_count = sum(1 for it in alert_items if it.due_status == "due_today")
        due_soon_count = sum(1 for it in alert_items if it.due_status == "due_soon")
        return DueAlertsSummaryResponse(
            alert_count=len(alert_items),
            overdue_count=overdue_count,
            due_today_count=due_today_count,
            due_soon_count=due_soon_count,
            items=alert_items[:limit],
        )
