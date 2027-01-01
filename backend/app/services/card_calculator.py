import calendar
from dataclasses import dataclass
from datetime import MAXYEAR, MINYEAR, date
from decimal import Decimal

from fastapi import status

from app.core.errors import AppError, ErrorCode
from app.core.money import ensure_storable_total, round_money

MAX_INSTALLMENTS = 120


@dataclass(frozen=True)
class ScheduledInstallment:
    installment_number: int
    amount: Decimal
    statement_year: int
    statement_month: int
    closing_date: date
    due_date: date
    expense_date: date


@dataclass(frozen=True)
class InstallmentScheduleResult:
    total_amount: Decimal
    base_installment_amount: Decimal
    items: list[ScheduledInstallment]


def date_out_of_range_error() -> AppError:
    return AppError(
        code=ErrorCode.COMMON_VALIDATION_ERROR,
        message="La fecha está fuera del rango permitido.",
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
    )


def add_months(year: int, month: int, offset: int) -> tuple[int, int]:
    total_months = year * 12 + (month - 1) + offset
    year, month_index = divmod(total_months, 12)
    if not MINYEAR <= year <= MAXYEAR:
        raise date_out_of_range_error()
    return year, month_index + 1


def compute_closing_date(year: int, month: int, closing_day: int) -> date:
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(closing_day, last_day))


def compute_due_date(
    statement_year: int,
    statement_month: int,
    closing_day: int,
    due_day: int,
) -> date:
    if due_day >= closing_day:
        due_year, due_month = statement_year, statement_month
    else:
        due_year, due_month = add_months(statement_year, statement_month, 1)
    last_day = calendar.monthrange(due_year, due_month)[1]
    return date(due_year, due_month, min(due_day, last_day))


def resolve_statement_period(expense_date: date, closing_day: int) -> tuple[int, int]:
    """Return (statement_year, statement_month) per RN-06 (closing_day inclusive)."""
    closing_this_month = compute_closing_date(
        expense_date.year, expense_date.month, closing_day
    )
    if expense_date <= closing_this_month:
        return expense_date.year, expense_date.month
    return add_months(expense_date.year, expense_date.month, 1)


def compute_installment_schedule(
    *,
    closing_day: int,
    due_day: int,
    input_mode: str,
    total_amount: Decimal | None,
    installment_amount: Decimal | None,
    total_installments: int,
    starting_installment: int,
    first_statement_year: int,
    first_statement_month: int,
) -> InstallmentScheduleResult:
    if total_installments < 2 or total_installments > MAX_INSTALLMENTS:
        raise AppError(
            code=ErrorCode.INSTALLMENT_INVALID_RANGE,
            message=f"Un plan de cuotas debe tener entre 2 y {MAX_INSTALLMENTS} cuotas.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            details={"max_installments": MAX_INSTALLMENTS},
        )
    if starting_installment < 1 or starting_installment > total_installments:
        raise AppError(
            code=ErrorCode.INSTALLMENT_INVALID_RANGE,
            message="La cuota inicial debe estar entre 1 y la cantidad total de cuotas.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            details={
                "starting_installment": starting_installment,
                "total_installments": total_installments,
            },
        )
    if first_statement_month < 1 or first_statement_month > 12:
        raise AppError(
            code=ErrorCode.INSTALLMENT_INVALID_RANGE,
            message="El mes del primer resumen debe estar entre 1 y 12.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    if input_mode == "total":
        if total_amount is None or total_amount <= Decimal("0"):
            raise AppError(
                code=ErrorCode.INSTALLMENT_INVALID_RANGE,
                message="Debés ingresar un total positivo para el modo total.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        resolved_total = round_money(total_amount)
        base_installment = round_money(resolved_total / Decimal(total_installments))
        last_installment = round_money(
            resolved_total - (base_installment * Decimal(total_installments - 1))
        )
        if base_installment <= Decimal("0") or last_installment <= Decimal("0"):
            raise AppError(
                code=ErrorCode.INSTALLMENT_INVALID_RANGE,
                message=(
                    "El importe total es demasiado bajo para dividirse "
                    "en esa cantidad de cuotas."
                ),
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
    elif input_mode == "per_installment":
        if installment_amount is None or installment_amount <= Decimal("0"):
            raise AppError(
                code=ErrorCode.INSTALLMENT_INVALID_RANGE,
                message="Debés ingresar un valor de cuota positivo para el modo per_installment.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        base_installment = round_money(installment_amount)
        last_installment = base_installment
        resolved_total = ensure_storable_total(
            round_money(base_installment * Decimal(total_installments))
        )
    else:
        raise AppError(
            code=ErrorCode.INSTALLMENT_INVALID_RANGE,
            message="Modo de ingreso de cuotas inválido.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    items: list[ScheduledInstallment] = []
    for installment_num in range(starting_installment, total_installments + 1):
        offset = installment_num - starting_installment
        stmt_year, stmt_month = add_months(first_statement_year, first_statement_month, offset)
        closing_dt = compute_closing_date(stmt_year, stmt_month, closing_day)
        due_dt = compute_due_date(stmt_year, stmt_month, closing_day, due_day)
        amount = last_installment if installment_num == total_installments else base_installment
        items.append(
            ScheduledInstallment(
                installment_number=installment_num,
                amount=amount,
                statement_year=stmt_year,
                statement_month=stmt_month,
                closing_date=closing_dt,
                due_date=due_dt,
                expense_date=closing_dt,
            )
        )

    return InstallmentScheduleResult(
        total_amount=resolved_total,
        base_installment_amount=base_installment,
        items=items,
    )
