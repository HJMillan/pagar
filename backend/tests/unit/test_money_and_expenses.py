from datetime import UTC, date, datetime
from decimal import Decimal

from app.core.clock import reset_clock_provider, set_clock_provider
from app.core.money import (
    ALLOWED_COLOR_TOKENS,
    format_decimal_str,
    round_money,
    round_percentage,
    round_rate,
    today_ar,
)


def test_round_half_up_rules() -> None:
    assert round_money(Decimal("0.005")) == Decimal("0.01")
    assert round_money(Decimal("10.125")) == Decimal("10.13")
    assert round_money(Decimal("10.124")) == Decimal("10.12")
    assert round_rate(Decimal("1000.12345")) == Decimal("1000.1235")
    assert round_percentage(Decimal("21.125")) == Decimal("21.13")
    assert format_decimal_str(Decimal("153000")) == "153000.00"


def test_today_ar_respects_utc_minus_3_boundary() -> None:
    # 02:30 UTC on Dec 30 is still 23:30 on Dec 29 in America/Argentina/Buenos_Aires (UTC-3).
    set_clock_provider(lambda: datetime(2026, 12, 30, 2, 30, 0, tzinfo=UTC))
    try:
        assert today_ar() == date(2026, 12, 29)
    finally:
        reset_clock_provider()


def test_allowed_color_tokens_excludes_hex_literals() -> None:
    assert "category-1" in ALLOWED_COLOR_TOKENS
    assert "card-neutral" in ALLOWED_COLOR_TOKENS
    assert "#ff0000" not in ALLOWED_COLOR_TOKENS
    assert "rgb(255,0,0)" not in ALLOWED_COLOR_TOKENS
