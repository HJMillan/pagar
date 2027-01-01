import calendar
from datetime import date
from decimal import Decimal
from math import ceil
from typing import Literal
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.errors import AppError, ErrorCode
from app.core.money import (
    MONEY_QUANT,
    PERCENTAGE_QUANT,
    RATE_QUANT,
    format_decimal_str,
    round_money,
    round_rate,
    signed_expense_value,
    today_ar,
)
from app.models.income import Income
from app.repositories.exchange_rate_repository import ExchangeRateRepository
from app.repositories.expense_repository import ExpenseRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.user_repository import UserRepository
from app.schemas.income import (
    IncomeCreateRequest,
    IncomePreviewRequest,
    IncomePreviewResponse,
    IncomeResponse,
    IncomeUpdateRequest,
    MonthlyBalanceResponse,
    PaginatedIncomesResponse,
    ViewMode,
)
from app.services.budget_income_calculator import (
    calculate_income_ars,
    calculate_monthly_balance,
)


def _to_income_response(income: Income) -> IncomeResponse:
    return IncomeResponse(
        id=income.id,
        concept=income.concept,
        source_type=income.source_type,  # type: ignore[arg-type]
        amount=format_decimal_str(round_money(income.amount), MONEY_QUANT),
        currency=income.currency,  # type: ignore[arg-type]
        income_date=income.income_date,
        exchange_rate=(
            format_decimal_str(round_rate(income.exchange_rate), RATE_QUANT)
            if income.exchange_rate is not None
            else None
        ),
        quote_kind=income.quote_kind,  # type: ignore[arg-type]
        rate_side=income.rate_side,  # type: ignore[arg-type]
        rate_source=income.rate_source,
        rate_date=income.rate_date,
        is_manual_rate=income.is_manual_rate,
        amount_ars=format_decimal_str(round_money(income.amount_ars), MONEY_QUANT),
        notes=income.notes,
        created_at=income.created_at,
        updated_at=income.updated_at,
    )


class IncomeService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._incomes = IncomeRepository(db)
        self._rates = ExchangeRateRepository(db)
        self._expenses = ExpenseRepository(db)
        self._users = UserRepository(db)

    async def _resolve_view_mode(self, user_id: UUID, view_mode: ViewMode | None) -> ViewMode:
        if view_mode is not None:
            return view_mode
        settings = await self._users.get_settings_by_user_id(user_id)
        if settings and settings.default_dashboard_view == "cash":
            return "cash"
        return "accrual"

    async def _resolve_usd_rate(
        self,
        *,
        user_id: UUID,
        income_date: date,
        quote_kind: Literal["billete", "divisa"] | None,
        rate_side: Literal["buy", "sell"] | None,
        manual_exchange_rate: Decimal | None,
    ) -> tuple[
        Decimal,
        Literal["billete", "divisa"] | None,
        Literal["buy", "sell"] | None,
        str,
        date,
        bool,
        bool,
    ]:
        if manual_exchange_rate is not None:
            return (
                round_rate(manual_exchange_rate),
                quote_kind,
                rate_side,
                "manual_user",
                income_date,
                False,
                True,
            )

        settings = await self._users.get_settings_by_user_id(user_id)
        effective_kind: Literal["billete", "divisa"] = quote_kind or (
            settings.default_quote_kind if settings else "billete"  # type: ignore[assignment]
        )
        effective_side: Literal["buy", "sell"] = rate_side or (
            settings.default_rate_side if settings else "sell"  # type: ignore[assignment]
        )

        rate = await self._rates.get_latest_on_or_before(
            quote_kind=effective_kind,
            target_date=income_date,
        )
        if rate is None:
            raise AppError(
                code=ErrorCode.RATE_NOT_AVAILABLE,
                message=(
                    f"No hay cotización disponible para {effective_kind} "
                    f"hasta la fecha {income_date.isoformat()}. "
                    "Podés ingresar una cotización manual."
                ),
                status_code=status.HTTP_404_NOT_FOUND,
                details={
                    "quote_kind": effective_kind,
                    "requested_date": income_date.isoformat(),
                },
            )

        selected = rate.buy if effective_side == "buy" else rate.sell
        return (
            round_rate(selected),
            effective_kind,
            effective_side,
            rate.source,
            rate.rate_date,
            rate.rate_date < income_date,
            False,
        )

    async def preview_income(
        self,
        *,
        user_id: UUID,
        payload: IncomePreviewRequest,
    ) -> IncomePreviewResponse:
        normalized_amount = round_money(payload.amount)
        if payload.currency == "ARS":
            return IncomePreviewResponse(
                amount=format_decimal_str(normalized_amount, MONEY_QUANT),
                currency="ARS",
                exchange_rate=None,
                quote_kind=None,
                rate_side=None,
                rate_source=None,
                rate_date=None,
                is_fallback_date=False,
                is_manual_rate=False,
                amount_ars=format_decimal_str(normalized_amount, MONEY_QUANT),
            )

        rate_val, q_kind, r_side, r_source, r_date, is_fallback, is_manual = (
            await self._resolve_usd_rate(
                user_id=user_id,
                income_date=payload.income_date,
                quote_kind=payload.quote_kind,
                rate_side=payload.rate_side,
                manual_exchange_rate=payload.manual_exchange_rate,
            )
        )
        amount_ars = calculate_income_ars(
            amount=normalized_amount,
            currency="USD",
            exchange_rate=rate_val,
        )
        return IncomePreviewResponse(
            amount=format_decimal_str(normalized_amount, MONEY_QUANT),
            currency="USD",
            exchange_rate=format_decimal_str(rate_val, RATE_QUANT),
            quote_kind=q_kind,
            rate_side=r_side,
            rate_source=r_source,
            rate_date=r_date,
            is_fallback_date=is_fallback,
            is_manual_rate=is_manual,
            amount_ars=format_decimal_str(amount_ars, MONEY_QUANT),
        )

    async def list_incomes(
        self,
        *,
        user_id: UUID,
        page: int,
        page_size: int,
        date_from: date | None = None,
        date_to: date | None = None,
        year: int | None = None,
        month: int | None = None,
        currency: str | None = None,
        source_type: str | None = None,
        search: str | None = None,
    ) -> PaginatedIncomesResponse:
        items, total = await self._incomes.list_paginated_for_user(
            user_id=user_id,
            page=page,
            page_size=page_size,
            date_from=date_from,
            date_to=date_to,
            year=year,
            month=month,
            currency=currency,
            source_type=source_type,
            search=search,
        )
        total_pages = ceil(total / page_size) if total > 0 else 0
        return PaginatedIncomesResponse(
            items=[_to_income_response(item) for item in items],
            page=page,
            page_size=page_size,
            total=total,
            total_pages=total_pages,
        )

    async def create_income(
        self,
        *,
        user_id: UUID,
        payload: IncomeCreateRequest,
    ) -> IncomeResponse:
        normalized_amount = round_money(payload.amount)
        if payload.currency == "ARS":
            income = Income(
                user_id=user_id,
                concept=payload.concept.strip(),
                source_type=payload.source_type,
                amount=normalized_amount,
                currency="ARS",
                income_date=payload.income_date,
                exchange_rate=None,
                quote_kind=None,
                rate_side=None,
                rate_source=None,
                rate_date=None,
                is_manual_rate=False,
                amount_ars=normalized_amount,
                notes=payload.notes.strip() if payload.notes and payload.notes.strip() else None,
            )
        else:
            rate_val, q_kind, r_side, r_source, r_date, _is_fallback, is_manual = (
                await self._resolve_usd_rate(
                    user_id=user_id,
                    income_date=payload.income_date,
                    quote_kind=payload.quote_kind,
                    rate_side=payload.rate_side,
                    manual_exchange_rate=payload.manual_exchange_rate,
                )
            )
            amount_ars = calculate_income_ars(
                amount=normalized_amount,
                currency="USD",
                exchange_rate=rate_val,
            )
            income = Income(
                user_id=user_id,
                concept=payload.concept.strip(),
                source_type=payload.source_type,
                amount=normalized_amount,
                currency="USD",
                income_date=payload.income_date,
                exchange_rate=rate_val,
                quote_kind=q_kind,
                rate_side=r_side,
                rate_source=r_source,
                rate_date=r_date,
                is_manual_rate=is_manual,
                amount_ars=amount_ars,
                notes=payload.notes.strip() if payload.notes and payload.notes.strip() else None,
            )

        await self._incomes.create(income)
        await self._db.commit()
        await self._db.refresh(income)
        return _to_income_response(income)

    async def update_income(
        self,
        *,
        income_id: UUID,
        user_id: UUID,
        payload: IncomeUpdateRequest,
    ) -> IncomeResponse:
        income = await self._incomes.get_by_id_for_user(income_id, user_id)
        if income is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Ingreso no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        normalized_amount = round_money(payload.amount)
        income.concept = payload.concept.strip()
        income.source_type = payload.source_type
        income.amount = normalized_amount
        income.currency = payload.currency
        income.income_date = payload.income_date
        income.notes = payload.notes.strip() if payload.notes and payload.notes.strip() else None

        if payload.currency == "ARS":
            income.exchange_rate = None
            income.quote_kind = None
            income.rate_side = None
            income.rate_source = None
            income.rate_date = None
            income.is_manual_rate = False
            income.amount_ars = normalized_amount
        else:
            rate_val, q_kind, r_side, r_source, r_date, _is_fallback, is_manual = (
                await self._resolve_usd_rate(
                    user_id=user_id,
                    income_date=payload.income_date,
                    quote_kind=payload.quote_kind,
                    rate_side=payload.rate_side,
                    manual_exchange_rate=payload.manual_exchange_rate,
                )
            )
            income.exchange_rate = rate_val
            income.quote_kind = q_kind
            income.rate_side = r_side
            income.rate_source = r_source
            income.rate_date = r_date
            income.is_manual_rate = is_manual
            income.amount_ars = calculate_income_ars(
                amount=normalized_amount,
                currency="USD",
                exchange_rate=rate_val,
            )

        await self._db.commit()
        await self._db.refresh(income)
        return _to_income_response(income)

    async def delete_income(self, *, income_id: UUID, user_id: UUID) -> None:
        income = await self._incomes.get_by_id_for_user(income_id, user_id)
        if income is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Ingreso no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        await self._incomes.soft_delete(income, utc_now())
        await self._db.commit()

    async def get_monthly_balance(
        self,
        *,
        user_id: UUID,
        year: int | None = None,
        month: int | None = None,
        view_mode: ViewMode | None = None,
    ) -> MonthlyBalanceResponse:
        today = today_ar()
        target_year = year or today.year
        target_month = month or today.month
        effective_mode = await self._resolve_view_mode(user_id, view_mode)

        incomes = await self._incomes.list_for_period(
            user_id=user_id,
            year=target_year,
            month=target_month,
        )
        total_income_ars = Decimal("0.00")
        ars_income_ars = Decimal("0.00")
        usd_income_usd = Decimal("0.00")
        usd_income_ars = Decimal("0.00")
        for inc in incomes:
            total_income_ars += inc.amount_ars
            if inc.currency == "ARS":
                ars_income_ars += inc.amount_ars
            else:
                usd_income_usd += inc.amount
                usd_income_ars += inc.amount_ars

        last_day = calendar.monthrange(target_year, target_month)[1]
        expense_rows = await self._expenses.list_for_analytics(
            user_id=user_id,
            view_mode=effective_mode,
            date_from=date(target_year, target_month, 1),
            date_to=date(target_year, target_month, last_day),
            with_details=False,
        )
        total_expenses_ars = sum(
            (signed_expense_value(exp.total_ars, exp.entry_type) for exp, _ in expense_rows),
            Decimal("0.00"),
        )

        net_balance, savings_rate = calculate_monthly_balance(
            total_income_ars=total_income_ars,
            total_expenses_ars=total_expenses_ars,
        )

        return MonthlyBalanceResponse(
            period_year=target_year,
            period_month=target_month,
            view_mode=effective_mode,
            total_income_ars=format_decimal_str(round_money(total_income_ars), MONEY_QUANT),
            ars_income_ars=format_decimal_str(round_money(ars_income_ars), MONEY_QUANT),
            usd_income_usd=format_decimal_str(round_money(usd_income_usd), MONEY_QUANT),
            usd_income_ars=format_decimal_str(round_money(usd_income_ars), MONEY_QUANT),
            income_count=len(incomes),
            total_expenses_ars=format_decimal_str(round_money(total_expenses_ars), MONEY_QUANT),
            net_balance_ars=format_decimal_str(net_balance, MONEY_QUANT),
            savings_rate_pct=(
                format_decimal_str(savings_rate, PERCENTAGE_QUANT)
                if savings_rate is not None
                else None
            ),
        )
