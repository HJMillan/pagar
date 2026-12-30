from datetime import date

import pytest

from app.services.recurring_calculator import (
    compute_days_until,
    compute_next_due_date,
    evaluate_due_status,
    project_occurrences_in_range,
)


def test_compute_next_due_date_all_frequencies() -> None:
    base = date(2026, 3, 10)
    assert compute_next_due_date(base, "weekly") == date(2026, 3, 17)
    assert compute_next_due_date(base, "biweekly") == date(2026, 3, 24)
    assert compute_next_due_date(base, "monthly") == date(2026, 4, 10)
    assert compute_next_due_date(base, "quarterly") == date(2026, 6, 10)
    assert compute_next_due_date(base, "semiannual") == date(2026, 9, 10)
    assert compute_next_due_date(base, "annual") == date(2027, 3, 10)


def test_compute_next_due_date_preserves_anchor_day_31() -> None:
    jan_31 = date(2026, 1, 31)
    feb_28 = compute_next_due_date(jan_31, "monthly", day_of_month=31)
    assert feb_28 == date(2026, 2, 28)
    mar_31 = compute_next_due_date(feb_28, "monthly", day_of_month=31)
    assert mar_31 == date(2026, 3, 31)
    apr_30 = compute_next_due_date(mar_31, "monthly", day_of_month=31)
    assert apr_30 == date(2026, 4, 30)


def test_compute_next_due_date_leap_year_feb_29() -> None:
    leap_jan = date(2024, 1, 31)
    assert compute_next_due_date(leap_jan, "monthly", day_of_month=31) == date(2024, 2, 29)
    assert compute_next_due_date(date(2024, 2, 29), "annual", day_of_month=29) == date(2025, 2, 28)
    assert compute_next_due_date(date(2027, 2, 28), "annual", day_of_month=29) == date(2028, 2, 29)


def test_compute_next_due_date_invalid_frequency() -> None:
    with pytest.raises(ValueError):
        compute_next_due_date(date(2026, 1, 1), "daily")


def test_project_occurrences_in_range_with_weekly_and_end_date() -> None:
    occs = project_occurrences_in_range(
        next_due_date=date(2026, 12, 3),
        frequency="weekly",
        day_of_month=None,
        end_date=date(2026, 12, 20),
        range_start=date(2026, 12, 1),
        range_end=date(2026, 12, 31),
    )
    assert occs == [date(2026, 12, 3), date(2026, 12, 10), date(2026, 12, 17)]


def test_project_occurrences_includes_overdue_before_range_start() -> None:
    occs = project_occurrences_in_range(
        next_due_date=date(2026, 11, 25),
        frequency="monthly",
        day_of_month=25,
        end_date=None,
        range_start=date(2026, 12, 1),
        range_end=date(2026, 12, 31),
    )
    assert occs == [date(2026, 11, 25), date(2026, 12, 25)]


def test_project_occurrences_returns_empty_after_end_date() -> None:
    occs = project_occurrences_in_range(
        next_due_date=date(2027, 1, 10),
        frequency="monthly",
        day_of_month=10,
        end_date=date(2026, 12, 31),
        range_start=date(2026, 12, 1),
        range_end=date(2026, 12, 31),
    )
    assert occs == []


def test_evaluate_due_status_boundaries() -> None:
    today = date(2026, 12, 15)
    assert compute_days_until(date(2026, 12, 14), today) == -1
    assert (
        evaluate_due_status(due_date=date(2026, 12, 14), today=today, remind_days_before=3)
        == "overdue"
    )
    assert (
        evaluate_due_status(due_date=date(2026, 12, 15), today=today, remind_days_before=0)
        == "due_today"
    )
    assert (
        evaluate_due_status(due_date=date(2026, 12, 18), today=today, remind_days_before=3)
        == "due_soon"
    )
    assert (
        evaluate_due_status(due_date=date(2026, 12, 19), today=today, remind_days_before=3)
        == "upcoming"
    )
    assert (
        evaluate_due_status(
            due_date=date(2026, 12, 10),
            today=today,
            remind_days_before=3,
            is_completed=True,
        )
        == "completed"
    )
