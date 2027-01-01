import calendar
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from uuid import UUID

from app.core.money import round_money, round_percentage
from app.services.card_calculator import add_months

UNUSUAL_INCREASE_THRESHOLD_PCT = Decimal("25.00")


@dataclass(frozen=True)
class YearOverYearResult:
    current_period_label: str
    previous_period_label: str
    current_total_ars: Decimal
    previous_year_total_ars: Decimal
    delta_ars: Decimal
    delta_percentage: Decimal | None


@dataclass(frozen=True)
class CategoryCurrentMetric:
    category_id: UUID | None
    category_name: str
    color_token: str
    current_ars: Decimal


@dataclass(frozen=True)
class UnusualIncreaseResult:
    category_id: UUID | None
    category_name: str
    color_token: str
    current_ars: Decimal
    baseline_avg_ars: Decimal
    delta_ars: Decimal
    increase_pct: Decimal


def subtract_one_year(value: date) -> date:
    """Subtract one calendar year, clamping Feb 29 to Feb 28 in non-leap years."""
    year, month = add_months(value.year, value.month, -12)
    return value.replace(year=year, day=min(value.day, calendar.monthrange(year, month)[1]))


def compute_active_days(
    rows_dates: list[date],
    *,
    date_from: date | None = None,
    date_to: date | None = None,
) -> int:
    if date_from is not None and date_to is not None:
        return max(1, (date_to - date_from).days + 1)
    if not rows_dates:
        return 0
    return max(1, (max(rows_dates) - min(rows_dates)).days + 1)


def compute_daily_average(total_ars: Decimal, active_days: int) -> Decimal:
    if active_days <= 0:
        return Decimal("0.00")
    return round_money(total_ars / Decimal(active_days))


def compute_year_over_year(
    *,
    current_total: Decimal,
    previous_year_total: Decimal,
    current_label: str,
    previous_label: str,
) -> YearOverYearResult:
    cur = round_money(current_total)
    prev = round_money(previous_year_total)
    delta = round_money(cur - prev)
    if prev > Decimal("0.00"):
        delta_pct: Decimal | None = round_percentage((delta / prev) * Decimal("100"))
    else:
        delta_pct = None
    return YearOverYearResult(
        current_period_label=current_label,
        previous_period_label=previous_label,
        current_total_ars=cur,
        previous_year_total_ars=prev,
        delta_ars=delta,
        delta_percentage=delta_pct,
    )


def detect_unusual_increases(
    *,
    current_categories: list[CategoryCurrentMetric],
    baseline_3m_totals: dict[UUID | None, Decimal],
    threshold_pct: Decimal = UNUSUAL_INCREASE_THRESHOLD_PCT,
) -> list[UnusualIncreaseResult]:
    """Compare each category against the average of the previous 3 months."""
    alerts: list[UnusualIncreaseResult] = []
    for cat in current_categories:
        total_3m = baseline_3m_totals.get(cat.category_id, Decimal("0.00"))
        if total_3m <= Decimal("0.00"):
            continue
        baseline_avg = round_money(total_3m / Decimal("3"))
        if baseline_avg <= Decimal("0.00"):
            continue
        current_val = round_money(cat.current_ars)
        delta = round_money(current_val - baseline_avg)
        if delta <= Decimal("0.00"):
            continue
        increase_pct = round_percentage((delta / baseline_avg) * Decimal("100"))
        if increase_pct >= threshold_pct:
            alerts.append(
                UnusualIncreaseResult(
                    category_id=cat.category_id,
                    category_name=cat.category_name,
                    color_token=cat.color_token,
                    current_ars=current_val,
                    baseline_avg_ars=baseline_avg,
                    delta_ars=delta,
                    increase_pct=increase_pct,
                )
            )
    alerts.sort(key=lambda item: (item.increase_pct, item.delta_ars), reverse=True)
    return alerts
