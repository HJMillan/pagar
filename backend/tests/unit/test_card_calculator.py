from datetime import date
from decimal import Decimal

import pytest

from app.core.errors import AppError, ErrorCode
from app.services.card_calculator import (
    compute_closing_date,
    compute_due_date,
    compute_installment_schedule,
    resolve_statement_period,
)


def test_closing_date_clamps_short_months() -> None:
    assert compute_closing_date(2026, 2, 31) == date(2026, 2, 28)
    assert compute_closing_date(2024, 2, 31) == date(2024, 2, 29)
    assert compute_closing_date(2026, 4, 31) == date(2026, 4, 30)


def test_due_date_rollover_logic() -> None:
    # due_day >= closing_day -> same calendar month
    assert compute_due_date(2026, 12, closing_day=10, due_day=20) == date(2026, 12, 20)
    # due_day < closing_day -> next calendar month
    assert compute_due_date(2026, 12, closing_day=24, due_day=5) == date(2027, 1, 5)
    # clamping in February
    assert compute_due_date(2026, 1, closing_day=31, due_day=29) == date(2026, 2, 28)


def test_resolve_statement_period_closing_day_inclusive() -> None:
    # Exactly on closing_day -> enters current statement
    assert resolve_statement_period(date(2026, 12, 24), closing_day=24) == (2026, 12)
    # Day after closing_day -> enters next statement
    assert resolve_statement_period(date(2026, 12, 25), closing_day=24) == (2027, 1)
    # Short month clamp
    assert resolve_statement_period(date(2026, 2, 28), closing_day=31) == (2026, 2)


def test_total_mode_adjusts_rounding_on_last_installment() -> None:
    schedule = compute_installment_schedule(
        closing_day=24,
        due_day=5,
        input_mode="total",
        total_amount=Decimal("100.00"),
        installment_amount=None,
        total_installments=3,
        starting_installment=1,
        first_statement_year=2026,
        first_statement_month=11,
    )
    amounts = [item.amount for item in schedule.items]
    assert amounts == [Decimal("33.33"), Decimal("33.33"), Decimal("33.34")]
    assert sum(amounts) == Decimal("100.00")
    assert [(i.statement_year, i.statement_month) for i in schedule.items] == [
        (2026, 11),
        (2026, 12),
        (2027, 1),
    ]


def test_per_installment_mode_computes_exact_total() -> None:
    schedule = compute_installment_schedule(
        closing_day=20,
        due_day=2,
        input_mode="per_installment",
        total_amount=None,
        installment_amount=Decimal("15000.50"),
        total_installments=6,
        starting_installment=1,
        first_statement_year=2026,
        first_statement_month=12,
    )
    assert schedule.total_amount == Decimal("90003.00")
    assert schedule.base_installment_amount == Decimal("15000.50")
    assert all(item.amount == Decimal("15000.50") for item in schedule.items)


def test_in_progress_plan_5_of_12_emits_only_remaining_installments() -> None:
    schedule = compute_installment_schedule(
        closing_day=24,
        due_day=5,
        input_mode="total",
        total_amount=Decimal("1200000.00"),
        installment_amount=None,
        total_installments=12,
        starting_installment=5,
        first_statement_year=2026,
        first_statement_month=12,
    )
    assert [item.installment_number for item in schedule.items] == [5, 6, 7, 8, 9, 10, 11, 12]
    assert schedule.items[0].statement_year == 2026
    assert schedule.items[0].statement_month == 12
    assert schedule.items[-1].statement_year == 2027
    assert schedule.items[-1].statement_month == 7


def test_invalid_starting_installment_raises_error() -> None:
    with pytest.raises(AppError) as exc_info:
        compute_installment_schedule(
            closing_day=24,
            due_day=5,
            input_mode="total",
            total_amount=Decimal("1000.00"),
            installment_amount=None,
            total_installments=6,
            starting_installment=7,
            first_statement_year=2026,
            first_statement_month=12,
        )
    assert exc_info.value.code == ErrorCode.INSTALLMENT_INVALID_RANGE
    assert exc_info.value.status_code == 422


@pytest.mark.parametrize("bad_total", [121, 100000])
def test_excessive_total_installments_raises_error(bad_total: int) -> None:
    with pytest.raises(AppError) as exc_info:
        compute_installment_schedule(
            closing_day=24,
            due_day=5,
            input_mode="total",
            total_amount=Decimal("120000.00"),
            installment_amount=None,
            total_installments=bad_total,
            starting_installment=1,
            first_statement_year=2026,
            first_statement_month=12,
        )
    assert exc_info.value.code == ErrorCode.INSTALLMENT_INVALID_RANGE
    assert exc_info.value.status_code == 422


def test_max_valid_total_installments_succeeds() -> None:
    schedule = compute_installment_schedule(
        closing_day=24,
        due_day=5,
        input_mode="total",
        total_amount=Decimal("120000.00"),
        installment_amount=None,
        total_installments=120,
        starting_installment=1,
        first_statement_year=2026,
        first_statement_month=12,
    )
    assert len(schedule.items) == 120
    assert sum(item.amount for item in schedule.items) == Decimal("120000.00")
