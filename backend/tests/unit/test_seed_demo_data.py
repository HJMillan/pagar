from datetime import date
from decimal import Decimal

from app.jobs.seed_demo_data import (
    _charge_amount,
    _d2,
    _d4,
    _iter_business_days,
    _lookup_rate,
    _statement_state,
)


def test_rounding_helpers_use_round_half_up() -> None:
    assert _d2(Decimal("10.005")) == Decimal("10.01")
    assert _d2(Decimal("10.004")) == Decimal("10.00")
    assert _d4(Decimal("1420.00005")) == Decimal("1420.0001")


def test_business_days_skip_weekends_and_holidays() -> None:
    days = _iter_business_days(date(2026, 7, 6), date(2026, 7, 12))
    # 2026-07-09 is a national holiday; 11/12 are weekend.
    assert days == [date(2026, 7, 6), date(2026, 7, 7), date(2026, 7, 8), date(2026, 7, 10)]


def test_lookup_rate_falls_back_to_previous_business_day() -> None:
    rates = {date(2026, 7, 1): Decimal("1420.0000"), date(2026, 7, 3): Decimal("1425.5000")}
    assert _lookup_rate(rates, date(2026, 7, 3)) == (date(2026, 7, 3), Decimal("1425.5000"))
    assert _lookup_rate(rates, date(2026, 7, 5)) == (date(2026, 7, 3), Decimal("1425.5000"))
    assert _lookup_rate(rates, date(2026, 6, 20)) == (date(2026, 7, 1), Decimal("1420.0000"))


def test_charge_amount_and_statement_state() -> None:
    assert _charge_amount(Decimal("100.00"), None) == Decimal("0.00")
    rates = {date(2026, 7, 1): Decimal("1420.0000")}
    paid = _statement_state("visa", 2026, 7, date(2026, 7, 24), rates)
    assert paid["status"] == "paid"
    assert paid["official_exchange_rate"] == Decimal("1420.0000")
    assert _statement_state("mc", 2026, 12, date(2026, 12, 18), rates)["status"] == "closed"
    open_state = _statement_state("visa", 2027, 1, date(2027, 1, 24), rates)
    assert open_state["status"] == "open"
    assert open_state["official_exchange_rate"] is None
