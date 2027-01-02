from collections.abc import Collection, Sequence
from datetime import date
from decimal import Decimal
from math import ceil
from uuid import UUID

from fastapi import status
from sqlalchemy.exc import IntegrityError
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
    today_ar,
)
from app.models.expense import Expense, ExpenseCharge, ExpenseTag
from app.repositories.card_repository import CardRepository
from app.repositories.card_statement_repository import CardStatementRepository
from app.repositories.category_repository import CategoryRepository
from app.repositories.charge_rule_repository import ChargeRuleRepository
from app.repositories.exchange_rate_repository import ExchangeRateRepository
from app.repositories.expense_repository import ExpenseRepository
from app.repositories.tag_repository import TagRepository
from app.repositories.user_repository import UserRepository
from app.schemas.expense import (
    ExpenseCategorySummary,
    ExpenseChargePreview,
    ExpenseChargeResponse,
    ExpenseCreateRequest,
    ExpensePreviewRequest,
    ExpensePreviewResponse,
    ExpenseResponse,
    ExpenseSuggestionResponse,
    ExpenseTagSummary,
    ExpenseUpdateRequest,
    PaginatedExpensesResponse,
    RealCashflowResponse,
)
from app.services.card_calculator import resolve_statement_period
from app.services.tax_calculator import (
    ChargeRuleLike,
    TaxCalculationResult,
    calculate_expense_taxes,
    merge_saved_charges,
)


def _validate_currency_fields(
    *,
    currency: str,
    payment_method: str,
    card_id: UUID | None,
    expense_origin: str | None,
    usd_settlement: str | None,
    require_card: bool,
) -> None:
    if currency == "ARS" and (expense_origin is not None or usd_settlement is not None):
        raise AppError(
            code=ErrorCode.EXPENSE_INVALID_USD_FIELDS,
            message="Los gastos en ARS no deben incluir origen ni liquidación USD.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    if currency == "USD" and (expense_origin is None or usd_settlement is None):
        raise AppError(
            code=ErrorCode.EXPENSE_INVALID_USD_FIELDS,
            message="Los gastos en USD requieren expense_origin y usd_settlement.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    if require_card and payment_method == "credit_card" and card_id is None:
        raise AppError(
            code=ErrorCode.EXPENSE_CARD_REQUIRED,
            message="Debés seleccionar una tarjeta para gastos con credit_card.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )


def _initial_status(currency: str, payment_method: str) -> str:
    """Per RN-07: USD on a credit card waits for the official rate of its statement."""
    if currency == "USD" and payment_method == "credit_card":
        return "pending_confirmation"
    return "confirmed"


def _saved_rule_ids(expense: Expense) -> set[UUID]:
    return {c.charge_rule_id for c in expense.charges if c.charge_rule_id is not None}


def _keeps_snapshot(expense: Expense, payload: ExpensePreviewRequest) -> bool:
    """Per RN-03: the saved rate and percentages last until something they depend on changes."""
    if (
        payload.currency != expense.currency
        or payload.expense_date != expense.expense_date
        or payload.expense_origin != expense.expense_origin
        or payload.usd_settlement != expense.usd_settlement
    ):
        return False
    if expense.currency == "ARS":
        return True

    saved_card_id = expense.card_id if expense.payment_method == "credit_card" else None
    card_id = payload.card_id if payload.payment_method == "credit_card" else None
    if payload.manual_exchange_rate is None:
        same_rate = not expense.is_manual_rate
    else:
        same_rate = (
            expense.is_manual_rate
            and round_rate(payload.manual_exchange_rate) == expense.exchange_rate
        )
    return (
        same_rate
        and (payload.payment_method == "credit_card") == (expense.payment_method == "credit_card")
        and card_id == saved_card_id
        and payload.quote_kind in (None, expense.quote_kind)
        and payload.rate_side in (None, expense.rate_side)
    )


def _same_amounts(expense: Expense, payload: ExpensePreviewRequest) -> bool:
    return round_money(payload.amount) == expense.amount and (
        payload.enabled_charge_rule_ids is None
        or set(payload.enabled_charge_rule_ids) == _saved_rule_ids(expense)
    )


def build_expense_details(
    expense_id: UUID, *, tag_ids: list[UUID], calc: TaxCalculationResult
) -> tuple[list[ExpenseTag], list[ExpenseCharge]]:
    """Tags and frozen charges of a new expense, for `ExpenseRepository.create_many`."""
    return (
        [ExpenseTag(expense_id=expense_id, tag_id=tag_id) for tag_id in tag_ids],
        [
            ExpenseCharge(
                expense_id=expense_id,
                charge_rule_id=charge.charge_rule_id,
                name=charge.name,
                percentage=charge.percentage,
                calculation_base=charge.calculation_base,
                amount_ars=charge.amount_ars,
            )
            for charge in calc.charges
            if charge.enabled
        ],
    )


def _to_expense_response(expense: Expense) -> ExpenseResponse:
    category_summary = None
    if expense.category is not None:
        category_summary = ExpenseCategorySummary(
            id=expense.category.id,
            name=expense.category.name,
            color_token=expense.category.color_token,
            icon=expense.category.icon,
            is_deleted=expense.category.deleted_at is not None,
        )
    tags = [
        ExpenseTagSummary(
            id=tag.id,
            name=tag.name,
            color_token=tag.color_token,
            icon=tag.icon,
        )
        for tag in sorted(expense.tags, key=lambda t: t.name.lower())
    ]
    charges = [
        ExpenseChargeResponse(
            id=charge.id,
            charge_rule_id=charge.charge_rule_id,
            name=charge.name,
            percentage=format_decimal_str(charge.percentage, PERCENTAGE_QUANT),
            calculation_base=charge.calculation_base,  # type: ignore[arg-type]
            amount_ars=format_decimal_str(charge.amount_ars, MONEY_QUANT),
        )
        for charge in expense.charges
    ]
    return ExpenseResponse(
        id=expense.id,
        concept=expense.concept,
        amount=format_decimal_str(expense.amount, MONEY_QUANT),
        currency=expense.currency,  # type: ignore[arg-type]
        entry_type=expense.entry_type,  # type: ignore[arg-type]
        parent_expense_id=expense.parent_expense_id,
        payment_method=expense.payment_method,  # type: ignore[arg-type]
        category=category_summary,
        tags=tags,
        card_id=expense.card_id,
        statement_id=expense.statement_id,
        installment_plan_id=expense.installment_plan_id,
        installment_number=expense.installment_number,
        recurring_expense_id=expense.recurring_expense_id,
        expense_origin=expense.expense_origin,  # type: ignore[arg-type]
        usd_settlement=expense.usd_settlement,  # type: ignore[arg-type]
        expense_date=expense.expense_date,
        exchange_rate=(
            format_decimal_str(expense.exchange_rate, RATE_QUANT)
            if expense.exchange_rate is not None
            else None
        ),
        quote_kind=expense.quote_kind,  # type: ignore[arg-type]
        rate_side=expense.rate_side,  # type: ignore[arg-type]
        rate_source=expense.rate_source,
        rate_date=expense.rate_date,
        is_manual_rate=expense.is_manual_rate,
        base_amount_ars=format_decimal_str(expense.base_amount_ars, MONEY_QUANT),
        charges_ars=format_decimal_str(expense.charges_ars, MONEY_QUANT),
        total_ars=format_decimal_str(expense.total_ars, MONEY_QUANT),
        charges=charges,
        status=expense.status,  # type: ignore[arg-type]
        notes=expense.notes,
        created_at=expense.created_at,
        updated_at=expense.updated_at,
    )


class ExpenseService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._expenses = ExpenseRepository(db)
        self._cards = CardRepository(db)
        self._categories = CategoryRepository(db)
        self._tags = TagRepository(db)
        self._charge_rules = ChargeRuleRepository(db)
        self._statements = CardStatementRepository(db)
        self._exchange_rates = ExchangeRateRepository(db)
        self._users = UserRepository(db)

    async def _resolve_card_statement_id(
        self,
        *,
        user_id: UUID,
        card_id: UUID,
        expense_date: date,
        allow_deleted_card_id: UUID | None = None,
    ) -> tuple[UUID, UUID]:
        from app.services.card_statement_service import CardStatementService

        include_deleted = allow_deleted_card_id == card_id
        card = await self._cards.get_by_id_for_user(
            card_id, user_id, include_deleted=include_deleted
        )
        if card is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Tarjeta no encontrada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        stmt_year, stmt_month = resolve_statement_period(expense_date, card.closing_day)
        statement_service = CardStatementService(self._db)
        statement = await statement_service.get_or_create_statement(
            user_id=user_id,
            card=card,
            statement_year=stmt_year,
            statement_month=stmt_month,
            require_mutable=True,
        )
        return card.id, statement.id

    async def suggest_from_concept(
        self, user_id: UUID, concept: str
    ) -> ExpenseSuggestionResponse | None:
        """Propose what the last expense with the same concept had, if it still exists."""
        latest = await self._expenses.get_latest_with_concept(concept.strip(), user_id)
        if latest is None:
            return None
        category = latest.category
        card = (
            await self._cards.get_by_id_for_user(latest.card_id, user_id)
            if latest.card_id is not None
            else None
        )
        return ExpenseSuggestionResponse(
            category_id=category.id if category and category.deleted_at is None else None,
            payment_method=latest.payment_method,  # type: ignore[arg-type]
            card_id=card.id if card is not None else None,
        )

    async def _validate_category_and_tags(
        self,
        user_id: UUID,
        category_id: UUID | None,
        tag_ids: list[UUID],
        *,
        allow_deleted_category_id: UUID | None = None,
        current_tag_ids: Collection[UUID] = (),
    ) -> list[UUID]:
        if category_id is not None:
            include_deleted = allow_deleted_category_id == category_id
            category = await self._categories.get_by_id_for_user(
                category_id, user_id, include_deleted=include_deleted
            )
            if category is None:
                raise AppError(
                    code=ErrorCode.COMMON_NOT_FOUND,
                    message="Categoría no encontrada.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )

        unique_tag_ids = list(dict.fromkeys(tag_ids))
        # The ones the expense already has are valid even if they were deleted since.
        new_tag_ids = [tag_id for tag_id in unique_tag_ids if tag_id not in current_tag_ids]
        if new_tag_ids:
            found_tags = await self._tags.get_many_by_ids_for_user(new_tag_ids, user_id)
            if len(found_tags) != len(new_tag_ids):
                raise AppError(
                    code=ErrorCode.COMMON_NOT_FOUND,
                    message="Una o más etiquetas no existen o no te pertenecen.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
        return unique_tag_ids

    async def _resolve_usd_rate(
        self,
        user_id: UUID,
        payload: ExpensePreviewRequest,
    ) -> tuple[Decimal, str | None, str | None, str, date, bool, bool]:
        """
        Resolve base USD/ARS exchange rate without taxes.
        Never calls external scrapers or APIs — reads only exchange_rates table.
        """
        if payload.manual_exchange_rate is not None:
            return (
                round_rate(payload.manual_exchange_rate),
                payload.quote_kind,
                payload.rate_side,
                "manual_user",
                payload.expense_date,
                False,
                True,
            )

        user_settings = await self._users.get_settings_by_user_id(user_id)
        effective_kind = payload.quote_kind or (
            user_settings.default_quote_kind if user_settings else "billete"
        )
        effective_side = payload.rate_side or (
            user_settings.default_rate_side if user_settings else "sell"
        )

        stored_rate = await self._exchange_rates.get_latest_on_or_before(
            quote_kind=effective_kind,
            target_date=payload.expense_date,
        )
        if stored_rate is None:
            raise AppError(
                code=ErrorCode.RATE_NOT_AVAILABLE,
                message=(
                    f"No hay cotización {effective_kind} disponible para la fecha "
                    f"{payload.expense_date.isoformat()}. Cargá una cotización manual o "
                    "sincronizá la pizarra BNA."
                ),
                status_code=status.HTTP_404_NOT_FOUND,
                details={
                    "quote_kind": effective_kind,
                    "rate_side": effective_side,
                    "requested_date": payload.expense_date.isoformat(),
                },
            )

        selected_rate = stored_rate.buy if effective_side == "buy" else stored_rate.sell
        is_fallback = stored_rate.rate_date < payload.expense_date
        return (
            round_rate(selected_rate),
            stored_rate.quote_kind,
            effective_side,
            stored_rate.source,
            stored_rate.rate_date,
            is_fallback,
            False,
        )

    async def _compute_amounts(
        self,
        user_id: UUID,
        payload: ExpensePreviewRequest,
        *,
        snapshot: Expense | None = None,
    ) -> tuple[ExpensePreviewResponse, Decimal, Decimal, Decimal, Decimal | None]:
        """Price an expense. With `snapshot`, reuse the rate and percentages it already saved."""
        _validate_currency_fields(
            currency=payload.currency,
            payment_method=payload.payment_method,
            card_id=None,
            expense_origin=payload.expense_origin,
            usd_settlement=payload.usd_settlement,
            require_card=False,
        )

        exchange_rate: Decimal | None = None
        quote_kind: str | None = None
        rate_side: str | None = None
        rate_source: str | None = None
        rate_date: date | None = None
        is_fallback_date = False
        is_manual_rate = False

        if snapshot is not None:
            exchange_rate = snapshot.exchange_rate
            quote_kind = snapshot.quote_kind
            rate_side = snapshot.rate_side
            rate_source = snapshot.rate_source
            rate_date = snapshot.rate_date
            is_manual_rate = snapshot.is_manual_rate
            is_fallback_date = rate_date is not None and rate_date < snapshot.expense_date
        elif payload.currency == "USD":
            (
                exchange_rate,
                quote_kind,
                rate_side,
                rate_source,
                rate_date,
                is_fallback_date,
                is_manual_rate,
            ) = await self._resolve_usd_rate(user_id, payload)

        all_rules = await self._charge_rules.list_by_user(user_id)
        enabled_set = (
            set(payload.enabled_charge_rule_ids)
            if payload.enabled_charge_rule_ids is not None
            else None
        )
        rules: Sequence[ChargeRuleLike] = all_rules
        if snapshot is not None:
            rules = merge_saved_charges(
                rules=all_rules, saved_charges=snapshot.charges, currency=snapshot.currency
            )
            if enabled_set is None:
                enabled_set = _saved_rule_ids(snapshot)
        calc = calculate_expense_taxes(
            amount=payload.amount,
            currency=payload.currency,
            expense_date=payload.expense_date,
            rules=rules,
            exchange_rate=exchange_rate,
            expense_origin=payload.expense_origin,
            usd_settlement=payload.usd_settlement,
            enabled_rule_ids=enabled_set,
        )

        charge_previews = [
            ExpenseChargePreview(
                charge_rule_id=charge.charge_rule_id,
                code=charge.code,
                name=charge.name,
                percentage=format_decimal_str(charge.percentage, PERCENTAGE_QUANT),
                calculation_base=charge.calculation_base,  # type: ignore[arg-type]
                amount_ars=format_decimal_str(charge.amount_ars, MONEY_QUANT),
                enabled=charge.enabled,
            )
            for charge in calc.charges
        ]

        preview = ExpensePreviewResponse(
            amount=format_decimal_str(calc.amount, MONEY_QUANT),
            currency=payload.currency,
            exchange_rate=(
                format_decimal_str(calc.exchange_rate, RATE_QUANT)
                if calc.exchange_rate is not None
                else None
            ),
            quote_kind=quote_kind,  # type: ignore[arg-type]
            rate_side=rate_side,  # type: ignore[arg-type]
            rate_source=rate_source,
            rate_date=rate_date,
            is_fallback_date=is_fallback_date,
            is_manual_rate=is_manual_rate,
            base_amount_ars=format_decimal_str(calc.base_amount_ars, MONEY_QUANT),
            charges=charge_previews,
            charges_ars=format_decimal_str(calc.charges_ars, MONEY_QUANT),
            total_ars=format_decimal_str(calc.total_ars, MONEY_QUANT),
            real_cashflow=RealCashflowResponse(
                capital_amount=format_decimal_str(calc.capital_amount, MONEY_QUANT),
                capital_currency=calc.capital_currency,  # type: ignore[arg-type]
                taxes_ars=format_decimal_str(calc.charges_ars, MONEY_QUANT),
            ),
        )
        return (
            preview,
            calc.base_amount_ars,
            calc.charges_ars,
            calc.total_ars,
            calc.exchange_rate,
        )

    async def preview_expense(
        self, user_id: UUID, payload: ExpensePreviewRequest
    ) -> ExpensePreviewResponse:
        snapshot: Expense | None = None
        if payload.expense_id is not None:
            expense = await self._expenses.get_by_id_for_user(payload.expense_id, user_id)
            if expense is None:
                raise AppError(
                    code=ErrorCode.COMMON_NOT_FOUND,
                    message="Gasto no encontrado.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
            snapshot = expense if _keeps_snapshot(expense, payload) else None
        preview, *_ = await self._compute_amounts(user_id, payload, snapshot=snapshot)
        return preview

    def _build_charge_entities(
        self,
        expense_id: UUID,
        preview: ExpensePreviewResponse,
    ) -> list[ExpenseCharge]:
        entities: list[ExpenseCharge] = []
        for item in preview.charges:
            if not item.enabled:
                continue
            entities.append(
                ExpenseCharge(
                    expense_id=expense_id,
                    charge_rule_id=item.charge_rule_id,
                    name=item.name,
                    percentage=Decimal(item.percentage),
                    calculation_base=item.calculation_base,
                    amount_ars=Decimal(item.amount_ars),
                )
            )
        return entities

    async def _validate_refund_parent(
        self,
        *,
        user_id: UUID,
        entry_type: str,
        parent_expense_id: UUID | None,
        current: Expense | None = None,
    ) -> None:
        if entry_type == "expense" and parent_expense_id is not None:
            raise AppError(
                code=ErrorCode.EXPENSE_INVALID_REFUND,
                message="Solo los reintegros pueden vincularse a un gasto original.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        if (
            current is not None
            and entry_type == "refund"
            and current.entry_type != "refund"
            and await self._expenses.has_refunds(current.id, user_id)
        ):
            raise AppError(
                code=ErrorCode.EXPENSE_INVALID_REFUND,
                message="Este gasto tiene reintegros vinculados y no puede pasar a ser uno.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        if parent_expense_id is None:
            return
        if current is not None and parent_expense_id == current.parent_expense_id:
            # Already linked: it stays valid even if the original expense was deleted since.
            return
        if current is not None and parent_expense_id == current.id:
            raise AppError(
                code=ErrorCode.EXPENSE_INVALID_REFUND,
                message="Un reintegro no puede referenciarse a sí mismo.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        parent = await self._expenses.get_by_id_for_user(parent_expense_id, user_id)
        if parent is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Gasto original no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if parent.entry_type == "refund":
            raise AppError(
                code=ErrorCode.EXPENSE_INVALID_REFUND,
                message="Un reintegro no puede vincularse a otro reintegro.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )

    async def create_expense(
        self,
        user_id: UUID,
        payload: ExpenseCreateRequest,
        *,
        recurring_expense_id: UUID | None = None,
        recurring_due_date: date | None = None,
        commit: bool = True,
    ) -> ExpenseResponse:
        _validate_currency_fields(
            currency=payload.currency,
            payment_method=payload.payment_method,
            card_id=payload.card_id,
            expense_origin=payload.expense_origin,
            usd_settlement=payload.usd_settlement,
            require_card=True,
        )
        await self._validate_refund_parent(
            user_id=user_id,
            entry_type=payload.entry_type,
            parent_expense_id=payload.parent_expense_id,
        )
        tag_ids = await self._validate_category_and_tags(
            user_id, payload.category_id, payload.tag_ids
        )
        preview, base_ars, charges_ars, total_ars, exchange_rate = (
            await self._compute_amounts(
                user_id,
                ExpensePreviewRequest(
                    amount=payload.amount,
                    currency=payload.currency,
                    payment_method=payload.payment_method,
                    expense_origin=payload.expense_origin,
                    usd_settlement=payload.usd_settlement,
                    expense_date=payload.expense_date,
                    quote_kind=payload.quote_kind,
                    rate_side=payload.rate_side,
                    manual_exchange_rate=payload.manual_exchange_rate,
                    enabled_charge_rule_ids=payload.enabled_charge_rule_ids,
                ),
            )
        )

        resolved_card_id: UUID | None = None
        resolved_statement_id: UUID | None = None
        if payload.payment_method == "credit_card" and payload.card_id is not None:
            resolved_card_id, resolved_statement_id = await self._resolve_card_statement_id(
                user_id=user_id,
                card_id=payload.card_id,
                expense_date=payload.expense_date,
            )

        expense = Expense(
            user_id=user_id,
            category_id=payload.category_id,
            card_id=resolved_card_id,
            statement_id=resolved_statement_id,
            recurring_expense_id=recurring_expense_id,
            recurring_due_date=recurring_due_date,
            concept=payload.concept.strip(),
            amount=round_money(payload.amount),
            currency=payload.currency,
            entry_type=payload.entry_type,
            parent_expense_id=payload.parent_expense_id if payload.entry_type == "refund" else None,
            payment_method=payload.payment_method,
            expense_origin=payload.expense_origin if payload.currency == "USD" else None,
            usd_settlement=payload.usd_settlement if payload.currency == "USD" else None,
            expense_date=payload.expense_date,
            exchange_rate=exchange_rate,
            quote_kind=preview.quote_kind,
            rate_side=preview.rate_side,
            rate_source=preview.rate_source,
            rate_date=preview.rate_date,
            is_manual_rate=preview.is_manual_rate,
            base_amount_ars=base_ars,
            charges_ars=charges_ars,
            total_ars=total_ars,
            status=_initial_status(payload.currency, payload.payment_method),
            notes=payload.notes.strip() if payload.notes else None,
        )
        await self._expenses.create(expense)
        await self._expenses.replace_tags(expense.id, tag_ids)
        charges = self._build_charge_entities(expense.id, preview)
        await self._expenses.replace_charges(expense.id, charges)
        if commit:
            await self._db.commit()
        else:
            await self._db.flush()
        loaded = await self._expenses.get_by_id_for_user(expense.id, user_id)
        if loaded is None:
            raise AppError(
                code=ErrorCode.COMMON_INTERNAL_ERROR,
                message="No se pudo recargar el gasto guardado.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return _to_expense_response(loaded)

    async def get_expense(self, expense_id: UUID, user_id: UUID) -> ExpenseResponse:
        expense = await self._expenses.get_by_id_for_user(expense_id, user_id)
        if expense is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Gasto no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return _to_expense_response(expense)

    async def list_expenses(
        self,
        *,
        user_id: UUID,
        page: int,
        page_size: int,
        date_from: date | None = None,
        date_to: date | None = None,
        year: int | None = None,
        month: int | None = None,
        category_id: UUID | None = None,
        tag_id: UUID | None = None,
        currency: str | None = None,
        payment_method: str | None = None,
        expense_origin: str | None = None,
        usd_settlement: str | None = None,
        card_id: UUID | None = None,
        statement_id: UUID | None = None,
        status: str | None = None,
        entry_type: str | None = None,
        view_mode: str = "accrual",
        search: str | None = None,
    ) -> PaginatedExpensesResponse:
        items, total = await self._expenses.list_paginated_for_user(
            user_id=user_id,
            page=page,
            page_size=page_size,
            date_from=date_from,
            date_to=date_to,
            year=year,
            month=month,
            category_id=category_id,
            tag_id=tag_id,
            currency=currency,
            payment_method=payment_method,
            expense_origin=expense_origin,
            usd_settlement=usd_settlement,
            card_id=card_id,
            statement_id=statement_id,
            status=status,
            entry_type=entry_type,
            view_mode=view_mode,
            search=search,
        )
        total_pages = ceil(total / page_size) if total > 0 else 0
        return PaginatedExpensesResponse(
            items=[_to_expense_response(item) for item in items],
            page=page,
            page_size=page_size,
            total=total,
            total_pages=total_pages,
        )

    async def update_expense(
        self,
        expense_id: UUID,
        user_id: UUID,
        payload: ExpenseUpdateRequest,
    ) -> ExpenseResponse:
        expense = await self._expenses.get_by_id_for_user(expense_id, user_id)
        if expense is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Gasto no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if expense.status == "paid":
            raise AppError(
                code=ErrorCode.EXPENSE_STATEMENT_PAID,
                message="No se puede modificar un gasto perteneciente a un resumen pagado.",
                status_code=status.HTTP_409_CONFLICT,
            )
        if expense.installment_plan_id is not None:
            raise AppError(
                code=ErrorCode.EXPENSE_PLAN_MANAGED,
                message="Las cuotas gestionadas por un plan no se editan individualmente.",
                status_code=status.HTTP_409_CONFLICT,
            )

        _validate_currency_fields(
            currency=payload.currency,
            payment_method=payload.payment_method,
            card_id=payload.card_id,
            expense_origin=payload.expense_origin,
            usd_settlement=payload.usd_settlement,
            require_card=True,
        )
        await self._validate_refund_parent(
            user_id=user_id,
            entry_type=payload.entry_type,
            parent_expense_id=payload.parent_expense_id,
            current=expense,
        )
        tag_ids = await self._validate_category_and_tags(
            user_id,
            payload.category_id,
            payload.tag_ids,
            allow_deleted_category_id=expense.category_id,
            current_tag_ids={tag.id for tag in expense.tags},
        )
        pricing = ExpensePreviewRequest(
            amount=payload.amount,
            currency=payload.currency,
            payment_method=payload.payment_method,
            expense_origin=payload.expense_origin,
            usd_settlement=payload.usd_settlement,
            expense_date=payload.expense_date,
            quote_kind=payload.quote_kind,
            rate_side=payload.rate_side,
            manual_exchange_rate=payload.manual_exchange_rate,
            enabled_charge_rule_ids=payload.enabled_charge_rule_ids,
            card_id=payload.card_id,
        )
        keeps_snapshot = _keeps_snapshot(expense, pricing)
        priced = None
        if not (keeps_snapshot and _same_amounts(expense, pricing)):
            priced = await self._compute_amounts(
                user_id, pricing, snapshot=expense if keeps_snapshot else None
            )

        resolved_card_id: UUID | None = None
        resolved_statement_id: UUID | None = None
        if (
            payload.payment_method == expense.payment_method == "credit_card"
            and payload.card_id == expense.card_id
            and payload.expense_date == expense.expense_date
            and expense.statement_id is not None
        ):
            # Same purchase: it stays in its statement even if the card's closing day changed.
            resolved_card_id, resolved_statement_id = expense.card_id, expense.statement_id
        elif payload.payment_method == "credit_card" and payload.card_id is not None:
            resolved_card_id, resolved_statement_id = await self._resolve_card_statement_id(
                user_id=user_id,
                card_id=payload.card_id,
                expense_date=payload.expense_date,
                allow_deleted_card_id=expense.card_id,
            )

        expense.category_id = payload.category_id
        expense.card_id = resolved_card_id
        expense.statement_id = resolved_statement_id
        expense.concept = payload.concept.strip()
        expense.amount = round_money(payload.amount)
        expense.currency = payload.currency
        expense.entry_type = payload.entry_type
        expense.parent_expense_id = (
            payload.parent_expense_id if payload.entry_type == "refund" else None
        )
        expense.payment_method = payload.payment_method
        expense.expense_origin = payload.expense_origin if payload.currency == "USD" else None
        expense.usd_settlement = payload.usd_settlement if payload.currency == "USD" else None
        expense.expense_date = payload.expense_date
        expense.notes = payload.notes.strip() if payload.notes else None
        initial_status = _initial_status(payload.currency, payload.payment_method)
        if not keeps_snapshot or initial_status == "confirmed":
            expense.status = initial_status

        if priced is not None:
            preview, base_ars, charges_ars, total_ars, exchange_rate = priced
            expense.exchange_rate = exchange_rate
            expense.quote_kind = preview.quote_kind
            expense.rate_side = preview.rate_side
            expense.rate_source = preview.rate_source
            expense.rate_date = preview.rate_date
            expense.is_manual_rate = preview.is_manual_rate
            expense.base_amount_ars = base_ars
            expense.charges_ars = charges_ars
            expense.total_ars = total_ars
            await self._expenses.replace_charges(
                expense.id, self._build_charge_entities(expense.id, preview)
            )

        await self._expenses.replace_tags(expense.id, tag_ids)
        await self._db.commit()
        # Tags and charges were replaced in the database: do not answer with the loaded ones.
        self._db.expire(expense)
        loaded = await self._expenses.get_by_id_for_user(expense_id, user_id)
        if loaded is None:
            raise AppError(
                code=ErrorCode.COMMON_INTERNAL_ERROR,
                message="No se pudo recargar el gasto guardado.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return _to_expense_response(loaded)

    async def delete_expense(self, expense_id: UUID, user_id: UUID) -> None:
        expense = await self._expenses.get_by_id_for_user(expense_id, user_id)
        if expense is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Gasto no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if expense.status == "paid":
            raise AppError(
                code=ErrorCode.EXPENSE_STATEMENT_PAID,
                message="No se puede eliminar un gasto perteneciente a un resumen pagado.",
                status_code=status.HTTP_409_CONFLICT,
            )
        if expense.installment_plan_id is not None:
            raise AppError(
                code=ErrorCode.EXPENSE_PLAN_MANAGED,
                message="Las cuotas no se eliminan de a una. Anulá el plan desde Tarjetas.",
                status_code=status.HTTP_409_CONFLICT,
            )
        await self._expenses.soft_delete(expense, utc_now())
        await self._db.commit()

    async def restore_expense(self, expense_id: UUID, user_id: UUID) -> ExpenseResponse:
        """Undo a deletion. An expense that is not deleted is returned as it is."""
        expense = await self._expenses.get_by_id_for_user(
            expense_id, user_id, include_deleted=True
        )
        if expense is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Gasto no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if expense.deleted_at is None:
            return _to_expense_response(expense)
        if expense.statement_id is not None:
            statement = await self._statements.get_by_id_for_user(expense.statement_id, user_id)
            if statement is not None and statement.status == "paid":
                raise AppError(
                    code=ErrorCode.EXPENSE_STATEMENT_PAID,
                    message="Su resumen ya está pagado. Reabrilo para recuperar el gasto.",
                    status_code=status.HTTP_409_CONFLICT,
                )
        try:
            await self._expenses.restore(expense)
        except IntegrityError as exc:
            # The only unique index is the one of recurring expenses by due date
            await self._db.rollback()
            raise AppError(
                code=ErrorCode.COMMON_CONFLICT,
                message="Ese vencimiento ya se volvió a registrar: recuperarlo lo duplicaría.",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc
        await self._db.commit()
        await self._db.refresh(expense)
        return _to_expense_response(expense)

    async def repeat_expense(self, expense_id: UUID, user_id: UUID) -> ExpenseResponse:
        source = await self._expenses.get_by_id_for_user(expense_id, user_id)
        if source is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Gasto no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        active_category_id = (
            source.category_id
            if source.category is not None and source.category.deleted_at is None
            else None
        )
        active_tag_ids = [tag.id for tag in source.tags if tag.deleted_at is None]
        enabled_rule_ids = [
            charge.charge_rule_id for charge in source.charges if charge.charge_rule_id is not None
        ]
        # No charges means the user turned them off. If all their rules are gone, use the defaults.
        enabled_charge_rule_ids = (
            enabled_rule_ids if enabled_rule_ids or not source.charges else None
        )
        if source.card_id is not None:
            card = await self._cards.get_by_id_for_user(source.card_id, user_id)
            if card is None:
                raise AppError(
                    code=ErrorCode.EXPENSE_CARD_REQUIRED,
                    message="La tarjeta de este gasto fue eliminada. Elegí otra para repetirlo.",
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                )
        parent_expense_id = source.parent_expense_id
        if parent_expense_id is not None:
            parent = await self._expenses.get_by_id_for_user(parent_expense_id, user_id)
            parent_expense_id = parent.id if parent is not None else None
        # Per RN-10: repeating a USD expense without manual rate fetches the latest BNA rate.
        keep_manual_rate = source.currency == "USD" and source.is_manual_rate

        return await self.create_expense(
            user_id,
            ExpenseCreateRequest(
                concept=source.concept,
                amount=source.amount,
                currency=source.currency,  # type: ignore[arg-type]
                entry_type=source.entry_type,  # type: ignore[arg-type]
                parent_expense_id=parent_expense_id,
                payment_method=source.payment_method,  # type: ignore[arg-type]
                category_id=active_category_id,
                card_id=source.card_id,
                tag_ids=active_tag_ids,
                expense_origin=source.expense_origin,  # type: ignore[arg-type]
                usd_settlement=source.usd_settlement,  # type: ignore[arg-type]
                expense_date=today_ar(),
                quote_kind=source.quote_kind,  # type: ignore[arg-type]
                rate_side=source.rate_side,  # type: ignore[arg-type]
                manual_exchange_rate=source.exchange_rate if keep_manual_rate else None,
                enabled_charge_rule_ids=enabled_charge_rule_ids,
                notes=source.notes,
            ),
        )
