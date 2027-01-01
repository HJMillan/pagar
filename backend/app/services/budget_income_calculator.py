from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from fastapi import status

from app.core.errors import AppError, ErrorCode
from app.core.money import ensure_storable_total, round_money, round_percentage

BudgetStatusKind = Literal["ok", "warning", "exceeded"]


@dataclass(frozen=True)
class BudgetEvaluation:
    spent_ars: Decimal
    remaining_ars: Decimal
    spent_pct: Decimal
    status: BudgetStatusKind


def evaluate_budget_status(
    *,
    limit_ars: Decimal,
    spent_ars: Decimal,
    alert_threshold_pct: Decimal,
) -> BudgetEvaluation:
    normalized_limit = round_money(limit_ars)
    normalized_spent = round_money(spent_ars)
    normalized_threshold = round_percentage(alert_threshold_pct)

    remaining = round_money(normalized_limit - normalized_spent)
    if normalized_limit > Decimal("0.00"):
        spent_pct = round_percentage((normalized_spent / normalized_limit) * Decimal("100"))
    else:
        spent_pct = Decimal("0.00")

    if spent_pct >= Decimal("100.00"):
        budget_status: BudgetStatusKind = "exceeded"
    elif spent_pct >= normalized_threshold:
        budget_status = "warning"
    else:
        budget_status = "ok"

    return BudgetEvaluation(
        spent_ars=normalized_spent,
        remaining_ars=remaining,
        spent_pct=spent_pct,
        status=budget_status,
    )


def calculate_income_ars(
    *,
    amount: Decimal,
    currency: str,
    exchange_rate: Decimal | None,
) -> Decimal:
    if currency == "ARS":
        return round_money(amount)
    if exchange_rate is None or exchange_rate <= Decimal("0"):
        raise ValueError("USD income requires a positive base exchange_rate.")
    amount_ars = ensure_storable_total(round_money(amount * exchange_rate))
    if amount_ars <= Decimal("0"):
        raise AppError(
            code=ErrorCode.COMMON_VALIDATION_ERROR,
            message="El total en pesos es menor a un centavo. Revisá el monto y la cotización.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    return amount_ars


def calculate_monthly_balance(
    *,
    total_income_ars: Decimal,
    total_expenses_ars: Decimal,
) -> tuple[Decimal, Decimal | None]:
    income = round_money(total_income_ars)
    expenses = round_money(total_expenses_ars)
    net_balance = round_money(income - expenses)
    if income > Decimal("0.00"):
        savings_rate = round_percentage((net_balance / income) * Decimal("100"))
    else:
        savings_rate = None
    return net_balance, savings_rate
