from collections.abc import Sequence
from datetime import date
from decimal import Decimal
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.errors import AppError, ErrorCode
from app.core.money import (
    MONEY_QUANT,
    RATE_QUANT,
    format_decimal_str,
    round_money,
    round_rate,
    signed_expense_value,
    today_ar,
)
from app.models.card import Card, CardStatement
from app.models.charge_rule import ChargeRule
from app.models.expense import Expense, ExpenseCharge
from app.repositories.card_statement_repository import CardStatementRepository, StatementPeriod
from app.repositories.charge_rule_repository import ChargeRuleRepository
from app.repositories.expense_repository import ExpenseRepository, StatementTotals
from app.repositories.installment_plan_repository import InstallmentPlanRepository
from app.schemas.card import CardSummary
from app.schemas.card_statement import (
    CardStatementConfirmRequest,
    CardStatementDetailResponse,
    CardStatementResponse,
    StatementExpenseConfirmRequest,
)
from app.services.card_calculator import compute_closing_date, compute_due_date
from app.services.expense_service import _to_expense_response
from app.services.tax_calculator import (
    ChargeRuleLike,
    calculate_expense_taxes,
    filter_applicable_rules,
    merge_saved_charges,
)

STATEMENT_RATE_SOURCE = "statement_official"


def _build_card_summary(card: Card) -> CardSummary:
    return CardSummary(
        id=card.id,
        name=card.name,
        closing_day=card.closing_day,
        due_day=card.due_day,
        color_token=card.color_token,
        is_deleted=card.deleted_at is not None,
    )


EMPTY_STATEMENT_TOTALS = StatementTotals(Decimal("0.00"), Decimal("0.00"), 0, 0)


def _aggregate_statement_expenses(expenses: list[Expense]) -> StatementTotals:
    """Total loaded expenses. Must match `ExpenseRepository.get_totals_by_statement`."""
    total_ars = Decimal("0.00")
    total_usd_capital = Decimal("0.00")
    pending_usd_count = 0
    active_count = 0

    for exp in expenses:
        if exp.status == "cancelled":
            continue
        active_count += 1
        total_ars += signed_expense_value(exp.total_ars, exp.entry_type)
        if exp.currency == "USD":
            total_usd_capital += signed_expense_value(exp.amount, exp.entry_type)
            if exp.status == "pending_confirmation":
                pending_usd_count += 1

    return StatementTotals(
        total_ars=round_money(total_ars),
        total_usd_capital=round_money(total_usd_capital),
        pending_usd_count=pending_usd_count,
        active_count=active_count,
    )


def _to_statement_response(
    statement: CardStatement, totals: StatementTotals
) -> CardStatementResponse:
    total_ars, total_usd, pending_usd, active_count = totals
    return CardStatementResponse(
        id=statement.id,
        card=_build_card_summary(statement.card),
        statement_year=statement.statement_year,
        statement_month=statement.statement_month,
        closing_date=statement.closing_date,
        due_date=statement.due_date,
        official_exchange_rate=(
            format_decimal_str(statement.official_exchange_rate, RATE_QUANT)
            if statement.official_exchange_rate is not None
            else None
        ),
        status=statement.status,  # type: ignore[arg-type]
        total_ars=format_decimal_str(total_ars, MONEY_QUANT),
        total_usd_capital=format_decimal_str(total_usd, MONEY_QUANT),
        pending_usd_count=pending_usd,
        expense_count=active_count,
        confirmed_at=statement.confirmed_at,
        paid_at=statement.paid_at,
        created_at=statement.created_at,
        updated_at=statement.updated_at,
    )


class CardStatementService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._statements = CardStatementRepository(db)
        self._expenses = ExpenseRepository(db)
        self._charge_rules = ChargeRuleRepository(db)
        self._plans = InstallmentPlanRepository(db)

    async def get_or_create_statement(
        self,
        *,
        user_id: UUID,
        card: Card,
        statement_year: int,
        statement_month: int,
        require_mutable: bool = True,
    ) -> CardStatement:
        period = StatementPeriod(card.id, statement_year, statement_month)
        statements = await self.get_or_create_statements(
            user_id=user_id, cards_by_period={period: card}, require_mutable=require_mutable
        )
        return statements[period]

    async def get_or_create_statements(
        self,
        *,
        user_id: UUID,
        cards_by_period: dict[StatementPeriod, Card],
        require_mutable: bool = True,
    ) -> dict[StatementPeriod, CardStatement]:
        """Find or open several statements with the same queries as for one."""
        if not cards_by_period:
            return {}
        statements = await self._statements.get_by_periods(user_id, cards_by_period)
        missing = {
            period: (
                compute_closing_date(period.year, period.month, card.closing_day),
                compute_due_date(period.year, period.month, card.closing_day, card.due_day),
            )
            for period, card in cards_by_period.items()
            if period not in statements
        }
        if missing:
            await self._statements.create_absent(user_id, missing)
            statements |= await self._statements.get_by_periods(user_id, missing)

        for period in cards_by_period:
            statement = statements.get(period)
            if statement is None:
                raise AppError(
                    code=ErrorCode.COMMON_INTERNAL_ERROR,
                    message="No se pudo abrir el resumen de la tarjeta.",
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                )
            if require_mutable and statement.status == "paid":
                raise AppError(
                    code=ErrorCode.EXPENSE_STATEMENT_PAID,
                    message=(
                        "El resumen de este período ya está pagado. "
                        "Reabrilo antes de agregar o modificar gastos."
                    ),
                    status_code=status.HTTP_409_CONFLICT,
                    details={"statement_id": str(statement.id)},
                )
        return statements

    async def _get_owned_statement(self, statement_id: UUID, user_id: UUID) -> CardStatement:
        statement = await self._statements.get_by_id_for_user(statement_id, user_id)
        if statement is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Resumen no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return statement

    async def list_statements(
        self,
        *,
        user_id: UUID,
        card_id: UUID | None = None,
        year: int | None = None,
        month: int | None = None,
        status_filter: str | None = None,
    ) -> list[CardStatementResponse]:
        statements = await self._statements.list_for_user(
            user_id=user_id,
            card_id=card_id,
            year=year,
            month=month,
            status=status_filter,
        )
        totals = await self._expenses.get_totals_by_statement(
            [statement.id for statement in statements], user_id
        )
        return [
            _to_statement_response(statement, totals.get(statement.id, EMPTY_STATEMENT_TOTALS))
            for statement in statements
        ]

    async def get_statement_detail(
        self, statement_id: UUID, user_id: UUID
    ) -> CardStatementDetailResponse:
        statement = await self._get_owned_statement(statement_id, user_id)
        expenses = await self._expenses.list_by_statement(statement.id, user_id)
        base = _to_statement_response(statement, _aggregate_statement_expenses(expenses))
        return CardStatementDetailResponse(
            **base.model_dump(),
            expenses=[_to_expense_response(exp) for exp in expenses],
        )

    async def _recalculate_usd_expense(
        self,
        *,
        exp: Expense,
        official_rate: Decimal,
        all_rules: list[ChargeRule],
        closing_date: date,
        calc_date: date,
        usd_settlement_override: str | None = None,
    ) -> None:
        effective_settlement = usd_settlement_override or exp.usd_settlement
        rules: Sequence[ChargeRuleLike] = all_rules
        enabled_ids: set[UUID] | None = None
        if effective_settlement == exp.usd_settlement:
            # Per RN-06: same enabled charges, with today's percentage if the rule is still in
            # force and with the one saved in the expense otherwise.
            enabled_ids = {
                charge.charge_rule_id
                for charge in exp.charges
                if charge.charge_rule_id is not None
            }
            in_force = filter_applicable_rules(
                rules=all_rules,
                currency="USD",
                expense_date=calc_date,
                expense_origin=exp.expense_origin,
                usd_settlement=effective_settlement,
            )
            rules = merge_saved_charges(
                rules=all_rules,
                saved_charges=exp.charges,
                currency="USD",
                live_rule_ids={rule.id for rule in in_force},
            )
        calc = calculate_expense_taxes(
            amount=exp.amount,
            currency="USD",
            expense_date=calc_date,
            rules=rules,
            exchange_rate=official_rate,
            expense_origin=exp.expense_origin,
            usd_settlement=effective_settlement,
            enabled_rule_ids=enabled_ids,
        )
        exp.usd_settlement = effective_settlement
        exp.exchange_rate = official_rate
        exp.rate_source = STATEMENT_RATE_SOURCE
        exp.rate_date = closing_date
        exp.is_manual_rate = False
        exp.base_amount_ars = calc.base_amount_ars
        exp.charges_ars = calc.charges_ars
        exp.total_ars = calc.total_ars
        exp.status = "confirmed"

        new_charges = [
            ExpenseCharge(
                expense_id=exp.id,
                charge_rule_id=item.charge_rule_id,
                name=item.name,
                percentage=item.percentage,
                calculation_base=item.calculation_base,
                amount_ars=item.amount_ars,
            )
            for item in calc.charges
            if item.enabled
        ]
        await self._expenses.replace_charges(exp.id, new_charges)
        # They were replaced in the database: do not answer with the loaded ones.
        self._db.expire(exp, ["charges"])

    async def confirm_statement_expense(
        self,
        statement_id: UUID,
        expense_id: UUID,
        user_id: UUID,
        payload: StatementExpenseConfirmRequest,
    ) -> CardStatementDetailResponse:
        statement = await self._get_owned_statement(statement_id, user_id)
        if statement.status == "paid":
            raise AppError(
                code=ErrorCode.STATEMENT_INVALID_TRANSITION,
                message="No se puede confirmar consumos de un resumen ya pagado.",
                status_code=status.HTTP_409_CONFLICT,
            )
        exp = await self._expenses.get_by_id_for_user(expense_id, user_id)
        if exp is None or exp.statement_id != statement.id:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Consumo no encontrado en este resumen.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if exp.currency != "USD" or exp.status == "cancelled":
            raise AppError(
                code=ErrorCode.STATEMENT_INVALID_TRANSITION,
                message="Solo se pueden confirmar individualmente consumos USD activos.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )

        all_rules = await self._charge_rules.list_by_user(user_id)
        await self._recalculate_usd_expense(
            exp=exp,
            official_rate=round_rate(payload.official_exchange_rate),
            all_rules=all_rules,
            closing_date=statement.closing_date,
            calc_date=today_ar(),
            usd_settlement_override=payload.usd_settlement,
        )
        await self._db.commit()
        return await self.get_statement_detail(statement.id, user_id)

    async def confirm_statement(
        self,
        statement_id: UUID,
        user_id: UUID,
        payload: CardStatementConfirmRequest,
    ) -> CardStatementDetailResponse:
        statement = await self._get_owned_statement(statement_id, user_id)
        if statement.status == "paid":
            raise AppError(
                code=ErrorCode.STATEMENT_INVALID_TRANSITION,
                message="No se puede confirmar un resumen ya pagado.",
                status_code=status.HTTP_409_CONFLICT,
            )

        expenses = await self._expenses.list_by_statement(statement.id, user_id)
        expenses_by_id = {exp.id: exp for exp in expenses}
        all_rules = await self._charge_rules.list_by_user(user_id)
        calc_date = today_ar()

        overridden_ids: set[UUID] = set()
        for override in payload.expense_overrides:
            target = expenses_by_id.get(override.expense_id)
            if target is None or target.currency != "USD" or target.status == "cancelled":
                raise AppError(
                    code=ErrorCode.COMMON_NOT_FOUND,
                    message="Uno de los consumos indicados no pertenece a este resumen USD.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
            await self._recalculate_usd_expense(
                exp=target,
                official_rate=round_rate(override.official_exchange_rate),
                all_rules=all_rules,
                closing_date=statement.closing_date,
                calc_date=calc_date,
                usd_settlement_override=override.usd_settlement,
            )
            overridden_ids.add(target.id)

        pending_usd = [
            exp
            for exp in expenses
            if exp.currency == "USD"
            and exp.status == "pending_confirmation"
            and exp.id not in overridden_ids
        ]

        if pending_usd and payload.official_exchange_rate is None:
            raise AppError(
                code=ErrorCode.STATEMENT_RATE_REQUIRED,
                message=(
                    "Debés ingresar la cotización oficial del resumen para confirmar "
                    "los consumos en USD pendientes."
                ),
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )

        if payload.official_exchange_rate is not None:
            official_rate = round_rate(payload.official_exchange_rate)
            statement.official_exchange_rate = official_rate
            for exp in pending_usd:
                await self._recalculate_usd_expense(
                    exp=exp,
                    official_rate=official_rate,
                    all_rules=all_rules,
                    closing_date=statement.closing_date,
                    calc_date=calc_date,
                )

        for exp in expenses:
            if exp.currency == "ARS" and exp.status == "scheduled":
                exp.status = "confirmed"

        statement.confirmed_at = utc_now()
        statement.status = "closed"
        await self._db.commit()
        return await self.get_statement_detail(statement.id, user_id)

    async def mark_paid(
        self, statement_id: UUID, user_id: UUID
    ) -> CardStatementDetailResponse:
        statement = await self._get_owned_statement(statement_id, user_id)
        if statement.status == "paid":
            raise AppError(
                code=ErrorCode.STATEMENT_INVALID_TRANSITION,
                message="Este resumen ya está marcado como pagado.",
                status_code=status.HTTP_409_CONFLICT,
            )

        expenses = await self._expenses.list_by_statement(statement.id, user_id)
        touched_plan_ids: set[UUID] = set()
        for exp in expenses:
            if exp.status == "cancelled":
                continue
            exp.status = "paid"
            if exp.installment_plan_id is not None:
                touched_plan_ids.add(exp.installment_plan_id)

        statement.status = "paid"
        statement.paid_at = utc_now()
        await self._db.flush()

        for plan_id in touched_plan_ids:
            plan = await self._plans.get_by_id_for_user(plan_id, user_id)
            if plan is None or plan.status == "cancelled":
                continue
            plan_expenses = await self._plans.list_expenses_by_plan(plan_id, user_id)
            non_cancelled = [e for e in plan_expenses if e.status != "cancelled"]
            if non_cancelled and all(e.status == "paid" for e in non_cancelled):
                plan.status = "completed"

        await self._db.commit()
        return await self.get_statement_detail(statement.id, user_id)

    async def reopen_statement(
        self, statement_id: UUID, user_id: UUID
    ) -> CardStatementDetailResponse:
        statement = await self._get_owned_statement(statement_id, user_id)
        if statement.status != "paid":
            raise AppError(
                code=ErrorCode.STATEMENT_INVALID_TRANSITION,
                message="Solo se puede reabrir un resumen en estado pagado.",
                status_code=status.HTTP_409_CONFLICT,
            )

        expenses = await self._expenses.list_by_statement(statement.id, user_id)
        touched_plan_ids: set[UUID] = set()
        for exp in expenses:
            if exp.status == "paid":
                # Paying does not confirm the rate, so USD without the official one goes back.
                is_unconfirmed_usd = (
                    exp.currency == "USD" and exp.rate_source != STATEMENT_RATE_SOURCE
                )
                exp.status = "pending_confirmation" if is_unconfirmed_usd else "confirmed"
                if exp.installment_plan_id is not None:
                    touched_plan_ids.add(exp.installment_plan_id)

        statement.status = "closed"
        statement.paid_at = None
        await self._db.flush()

        for plan_id in touched_plan_ids:
            plan = await self._plans.get_by_id_for_user(plan_id, user_id)
            if plan is not None and plan.status == "completed":
                plan.status = "active"

        await self._db.commit()
        return await self.get_statement_detail(statement.id, user_id)
