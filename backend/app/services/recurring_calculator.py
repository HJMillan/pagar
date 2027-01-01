import calendar
from datetime import date, timedelta
from typing import Literal

from app.services.card_calculator import add_months, date_out_of_range_error

DueStatus = Literal["completed", "overdue", "due_today", "due_soon", "upcoming"]

_WEEK_DAYS: dict[str, int] = {"weekly": 7, "biweekly": 14}
_MONTH_OFFSETS: dict[str, int] = {
    "monthly": 1,
    "quarterly": 3,
    "semiannual": 6,
    "annual": 12,
}


def compute_next_due_date(
    current_due: date,
    frequency: str,
    day_of_month: int | None = None,
) -> date:
    """Compute next due date preserving anchor day_of_month for calendar-month frequencies."""
    if frequency in _WEEK_DAYS:
        try:
            return current_due + timedelta(days=_WEEK_DAYS[frequency])
        except OverflowError as exc:
            raise date_out_of_range_error() from exc
    offset = _MONTH_OFFSETS.get(frequency)
    if offset is None:
        raise ValueError(f"Unsupported recurring frequency: {frequency}")
    target_year, target_month = add_months(current_due.year, current_due.month, offset)
    anchor_day = day_of_month if day_of_month is not None else current_due.day
    last_day = calendar.monthrange(target_year, target_month)[1]
    return date(target_year, target_month, min(anchor_day, last_day))


def project_occurrences_in_range(
    *,
    next_due_date: date,
    frequency: str,
    day_of_month: int | None,
    end_date: date | None,
    range_start: date,
    range_end: date,
    max_iterations: int = 64,
) -> list[date]:
    """
    Return occurrences starting at next_due_date falling in [range_start, range_end].
    If next_due_date < range_start, it is included first so overdue pending cycles remain visible.
    """
    if end_date is not None and next_due_date > end_date:
        return []

    occurrences: list[date] = []
    cursor = next_due_date
    for _ in range(max_iterations):
        if end_date is not None and cursor > end_date:
            break
        if cursor > range_end:
            break
        if cursor >= range_start or cursor == next_due_date:
            occurrences.append(cursor)
        nxt = compute_next_due_date(cursor, frequency, day_of_month)
        if nxt <= cursor:
            break
        cursor = nxt
    return occurrences


def compute_days_until(due_date: date, today: date) -> int:
    return (due_date - today).days


def evaluate_due_status(
    *,
    due_date: date,
    today: date,
    remind_days_before: int,
    is_completed: bool = False,
) -> DueStatus:
    if is_completed:
        return "completed"
    days_until = compute_days_until(due_date, today)
    if days_until < 0:
        return "overdue"
    if days_until == 0:
        return "due_today"
    if days_until <= remind_days_before:
        return "due_soon"
    return "upcoming"
