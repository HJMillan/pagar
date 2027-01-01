from datetime import date, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import status

from app.core.clock import utc_now
from app.core.errors import AppError, ErrorCode

MONEY_QUANT = Decimal("0.01")
RATE_QUANT = Decimal("0.0001")
PERCENTAGE_QUANT = Decimal("0.01")

# Limits of NUMERIC(14, 2) and NUMERIC(14, 4).
MAX_MONEY_AMOUNT = Decimal("999999999999.99")
MAX_EXCHANGE_RATE = Decimal("9999999999.9999")

ALLOWED_COLOR_TOKENS: frozenset[str] = frozenset(
    {
        "category-1",
        "category-2",
        "category-3",
        "category-4",
        "category-5",
        "category-6",
        "category-7",
        "category-8",
        "category-9",
        "category-10",
        "card-neutral",
    }
)

try:
    AR_TIMEZONE = ZoneInfo("America/Argentina/Buenos_Aires")
except ZoneInfoNotFoundError:
    AR_TIMEZONE = timezone(timedelta(hours=-3))  # type: ignore[assignment]


def round_money(value: Decimal) -> Decimal:
    return value.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def round_rate(value: Decimal) -> Decimal:
    return value.quantize(RATE_QUANT, rounding=ROUND_HALF_UP)


def ensure_storable_total(total: Decimal) -> Decimal:
    """Reject a computed total above the column limit before it reaches the database."""
    if total > MAX_MONEY_AMOUNT:
        raise AppError(
            code=ErrorCode.COMMON_VALIDATION_ERROR,
            message="El total supera el máximo permitido. Revisá el monto y la cotización.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    return total


def round_percentage(value: Decimal) -> Decimal:
    return value.quantize(PERCENTAGE_QUANT, rounding=ROUND_HALF_UP)


def format_decimal_str(value: Decimal, quant: Decimal = MONEY_QUANT) -> str:
    return f"{value.quantize(quant, rounding=ROUND_HALF_UP)}"


def today_ar() -> date:
    """Return current calendar date in America/Argentina/Buenos_Aires (UTC-3)."""
    return utc_now().astimezone(AR_TIMEZONE).date()


def signed_expense_value(amount: Decimal, entry_type: str) -> Decimal:
    """Return negated amount for refunds so net aggregates stay exact without negative DB rows."""
    return -amount if entry_type == "refund" else amount
