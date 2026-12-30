from decimal import Decimal

import pytest

from app.services.budget_income_calculator import (
    calculate_income_ars,
    calculate_monthly_balance,
    evaluate_budget_status,
)


@pytest.mark.parametrize(
    ("limit_ars", "spent_ars", "threshold", "expected_status", "expected_pct", "expected_rem"),
    [
        (
            Decimal("100000.00"),
            Decimal("50000.00"),
            Decimal("80.00"),
            "ok",
            Decimal("50.00"),
            Decimal("50000.00"),
        ),
        (
            Decimal("100000.00"),
            Decimal("79999.99"),
            Decimal("80.00"),
            "warning",
            Decimal("80.00"),
            Decimal("20000.01"),
        ),
        (
            Decimal("100000.00"),
            Decimal("80000.00"),
            Decimal("80.00"),
            "warning",
            Decimal("80.00"),
            Decimal("20000.00"),
        ),
        (
            Decimal("100000.00"),
            Decimal("100000.00"),
            Decimal("80.00"),
            "exceeded",
            Decimal("100.00"),
            Decimal("0.00"),
        ),
        (
            Decimal("100000.00"),
            Decimal("125500.50"),
            Decimal("80.00"),
            "exceeded",
            Decimal("125.50"),
            Decimal("-25500.50"),
        ),
    ],
)
def test_evaluate_budget_status_matrix(
    limit_ars: Decimal,
    spent_ars: Decimal,
    threshold: Decimal,
    expected_status: str,
    expected_pct: Decimal,
    expected_rem: Decimal,
) -> None:
    result = evaluate_budget_status(
        limit_ars=limit_ars,
        spent_ars=spent_ars,
        alert_threshold_pct=threshold,
    )
    assert result.status == expected_status
    assert result.spent_pct == expected_pct
    assert result.remaining_ars == expected_rem


def test_calculate_income_ars_without_taxes_and_round_half_up() -> None:
    assert (
        calculate_income_ars(amount=Decimal("500000.005"), currency="ARS", exchange_rate=None)
        == Decimal("500000.01")
    )
    # USD 100.00 at BNA 1000.0000 => ARS 100000.00 (no RG 5617 / IVA / IIBB)
    assert (
        calculate_income_ars(
            amount=Decimal("100.00"),
            currency="USD",
            exchange_rate=Decimal("1000.0000"),
        )
        == Decimal("100000.00")
    )
    assert (
        calculate_income_ars(
            amount=Decimal("1.00"),
            currency="USD",
            exchange_rate=Decimal("1000.0050"),
        )
        == Decimal("1000.01")
    )
    with pytest.raises(ValueError, match="positive base exchange_rate"):
        calculate_income_ars(amount=Decimal("50.00"), currency="USD", exchange_rate=None)


def test_calculate_monthly_balance_cases() -> None:
    net, rate = calculate_monthly_balance(
        total_income_ars=Decimal("1000000.00"),
        total_expenses_ars=Decimal("750000.00"),
    )
    assert net == Decimal("250000.00")
    assert rate == Decimal("25.00")

    net_def, rate_def = calculate_monthly_balance(
        total_income_ars=Decimal("500000.00"),
        total_expenses_ars=Decimal("600000.00"),
    )
    assert net_def == Decimal("-100000.00")
    assert rate_def == Decimal("-20.00")

    net_zero, rate_zero = calculate_monthly_balance(
        total_income_ars=Decimal("0.00"),
        total_expenses_ars=Decimal("120000.00"),
    )
    assert net_zero == Decimal("-120000.00")
    assert rate_zero is None

    net_even, rate_even = calculate_monthly_balance(
        total_income_ars=Decimal("300000.00"),
        total_expenses_ars=Decimal("300000.00"),
    )
    assert net_even == Decimal("0.00")
    assert rate_even == Decimal("0.00")
