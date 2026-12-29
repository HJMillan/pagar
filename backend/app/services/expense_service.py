from datetime import date
from decimal import Decimal
from math import ceil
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
    round_percentage,
    round_rate,
    today_ar,
)
from app.models.charge_rule import ChargeRule
from app.models.expense import Expense, ExpenseCharge
from app.repositories.category_repository import CategoryRepository
from app.repositories.charge_rule_repository import ChargeRuleRepository
from app.repositories.expense_repository import ExpenseRepository
from app.repositories.tag_repository import TagRepository
from app.schemas.expense import (
    ExpenseCategorySummary,
    ExpenseChargePreview,
    ExpenseChargeResponse,
    ExpenseCreateRequest,
    ExpensePreviewRequest,
    ExpensePreviewResponse,
    ExpenseResponse,
    ExpenseTagSummary,
    ExpenseUpdateRequest,
    PaginatedExpensesResponse,
    RealCashflowResponse,
)


def _rule_is_valid_on(rule: ChargeRule, target_date: date) -> bool:
    if not rule.active:
        return False
    if rule.valid_from is not None and target_date < rule.valid_from:
        return False
    return not (rule.valid_to is not None and target_date > rule.valid_to)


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
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        )
    if currency == "USD" and (expense_origin is None or usd_settlement is None):
        raise AppError(
            code=ErrorCode.EXPENSE_INVALID_USD_FIELDS,
            message="Los gastos en USD requieren expense_origin y usd_settlement.",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        )
    if require_card and payment_method == "credit_card" and card_id is None:
        raise AppError(
            code=ErrorCode.EXPENSE_CARD_REQUIRED,
            message="Debés seleccionar una tarjeta para gastos con credit_card.",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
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
        payment_method=expense.payment_method,  # type: ignore[arg-type]
        category=category_summary,
        tags=tags,
        card_id=expense.card_id,
        statement_id=expense.statement_id,
        installment_plan_id=expense.installment_plan_id,
        installment_number=expense.installment_number,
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
        self._categories = CategoryRepository(db)
        self._tags = TagRepository(db)
        self._charge_rules = ChargeRuleRepository(db)

    async def _validate_category_and_tags(
        self,
        user_id: UUID,
        category_id: UUID | None,
        tag_ids: list[UUID],
        *,
        allow_deleted_category_id: UUID | None = None,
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
        if unique_tag_ids:
            found_tags = await self._tags.get_many_by_ids_for_user(unique_tag_ids, user_id)
            if len(found_tags) != len(unique_tag_ids):
                raise AppError(
                    code=ErrorCode.COMMON_NOT_FOUND,
                    message="Una o más etiquetas no existen o no te pertenecen.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
        return unique_tag_ids

    async def _compute_amounts(
        self,
        user_id: UUID,
        payload: ExpensePreviewRequest,
    ) -> tuple[ExpensePreviewResponse, Decimal, Decimal, Decimal, Decimal | None, list[ChargeRule]]:
        _validate_currency_fields(
            currency=payload.currency,
            payment_method=payload.payment_method,
            card_id=None,
            expense_origin=payload.expense_origin,
            usd_settlement=payload.usd_settlement,
            require_card=False,
        )

        amount = round_money(payload.amount)
        exchange_rate: Decimal | None = None
        quote_kind = None
        rate_side = None
        rate_source = None
        rate_date = None
        is_manual_rate = False

        if payload.currency == "ARS":
            base_amount_ars = amount
        else:
            if payload.manual_exchange_rate is None:
                raise AppError(
                    code=ErrorCode.RATE_NOT_AVAILABLE,
                    message=(
                        "No hay cotización BNA disponible todavía. "
                        "Ingresá una cotización manual (el módulo de cambio se integra en Etapa 4)."
                    ),
                    status_code=status.HTTP_404_NOT_FOUND,
                )
            exchange_rate = round_rate(payload.manual_exchange_rate)
            rate_source = "manual_user"
            rate_date = payload.expense_date
            is_manual_rate = True
            base_amount_ars = round_money(amount * exchange_rate)

        all_rules = await self._charge_rules.list_by_user(user_id)
        applicable_rules = [
            rule
            for rule in all_rules
            if rule.applies_to_currency == payload.currency
            and _rule_is_valid_on(rule, payload.expense_date)
        ]

        if payload.currency == "USD":
            candidate_rules = [
                rule
                for rule in applicable_rules
                if (
                    not rule.applies_to_origins
                    or payload.expense_origin in rule.applies_to_origins
                )
                and (
                    not rule.applies_to_settlements
                    or payload.usd_settlement in rule.applies_to_settlements
                )
            ]
        else:
            candidate_rules = applicable_rules

        enabled_ids = (
            set(payload.enabled_charge_rule_ids)
            if payload.enabled_charge_rule_ids is not None
            else (
                {rule.id for rule in candidate_rules}
                if payload.currency == "USD"
                else set()
            )
        )

        charge_previews: list[ExpenseChargePreview] = []
        selected_rules: list[ChargeRule] = []
        running_charges = Decimal("0.00")
        for rule in candidate_rules:
            pct = round_percentage(rule.percentage)
            enabled = rule.id in enabled_ids
            if enabled:
                base_for_tax = (
                    base_amount_ars
                    if rule.calculation_base == "BASE_AMOUNT"
                    else base_amount_ars + running_charges
                )
                charge_amount = round_money(base_for_tax * (pct / Decimal("100")))
                running_charges += charge_amount
                selected_rules.append(rule)
            else:
                charge_amount = Decimal("0.00")

            charge_previews.append(
                ExpenseChargePreview(
                    charge_rule_id=rule.id,
                    code=rule.code,
                    name=rule.name,
                    percentage=format_decimal_str(pct, PERCENTAGE_QUANT),
                    calculation_base=rule.calculation_base,  # type: ignore[arg-type]
                    amount_ars=format_decimal_str(charge_amount, MONEY_QUANT),
                    enabled=enabled,
                )
            )

        charges_ars = round_money(running_charges)
        total_ars = round_money(base_amount_ars + charges_ars)

        capital_currency = (
            "USD"
            if payload.currency == "USD" and payload.usd_settlement == "own_usd"
            else "ARS"
        )
        capital_amount = amount if capital_currency == "USD" else base_amount_ars

        preview = ExpensePreviewResponse(
            amount=format_decimal_str(amount, MONEY_QUANT),
            currency=payload.currency,
            exchange_rate=(
                format_decimal_str(exchange_rate, RATE_QUANT)
                if exchange_rate is not None
                else None
            ),
            quote_kind=quote_kind,
            rate_side=rate_side,
            rate_source=rate_source,
            rate_date=rate_date,
            is_fallback_date=False,
            is_manual_rate=is_manual_rate,
            base_amount_ars=format_decimal_str(base_amount_ars, MONEY_QUANT),
            charges=charge_previews,
            charges_ars=format_decimal_str(charges_ars, MONEY_QUANT),
            total_ars=format_decimal_str(total_ars, MONEY_QUANT),
            real_cashflow=RealCashflowResponse(
                capital_amount=format_decimal_str(capital_amount, MONEY_QUANT),
                capital_currency=capital_currency,  # type: ignore[arg-type]
                taxes_ars=format_decimal_str(charges_ars, MONEY_QUANT),
            ),
        )
        return preview, base_amount_ars, charges_ars, total_ars, exchange_rate, selected_rules

    async def preview_expense(
        self, user_id: UUID, payload: ExpensePreviewRequest
    ) -> ExpensePreviewResponse:
        preview, *_ = await self._compute_amounts(user_id, payload)
        return preview

    def _build_charge_entities(
        self,
        expense_id: UUID,
        preview: ExpensePreviewResponse,
        selected_rules: list[ChargeRule],
    ) -> list[ExpenseCharge]:
        rule_by_id = {rule.id: rule for rule in selected_rules}
        entities: list[ExpenseCharge] = []
        for item in preview.charges:
            if not item.enabled or item.charge_rule_id not in rule_by_id:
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

    async def create_expense(
        self, user_id: UUID, payload: ExpenseCreateRequest
    ) -> ExpenseResponse:
        _validate_currency_fields(
            currency=payload.currency,
            payment_method=payload.payment_method,
            card_id=payload.card_id,
            expense_origin=payload.expense_origin,
            usd_settlement=payload.usd_settlement,
            require_card=True,
        )
        tag_ids = await self._validate_category_and_tags(
            user_id, payload.category_id, payload.tag_ids
        )
        preview, base_ars, charges_ars, total_ars, exchange_rate, selected_rules = (
            await self._compute_amounts(
                user_id,
                ExpensePreviewRequest(
                    amount=payload.amount,
                    currency=payload.currency,
                    payment_method=payload.payment_method,
                    expense_origin=payload.expense_origin,
                    usd_settlement=payload.usd_settlement,
                    expense_date=payload.expense_date,
                    manual_exchange_rate=payload.manual_exchange_rate,
                    enabled_charge_rule_ids=payload.enabled_charge_rule_ids,
                ),
            )
        )

        initial_status = (
            "pending_confirmation"
            if payload.currency == "USD" and payload.payment_method == "credit_card"
            else "confirmed"
        )
        expense = Expense(
            user_id=user_id,
            category_id=payload.category_id,
            card_id=payload.card_id if payload.payment_method == "credit_card" else None,
            concept=payload.concept.strip(),
            amount=round_money(payload.amount),
            currency=payload.currency,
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
            status=initial_status,
            notes=payload.notes.strip() if payload.notes else None,
        )
        await self._expenses.create(expense)
        await self._expenses.replace_tags(expense.id, tag_ids)
        charges = self._build_charge_entities(expense.id, preview, selected_rules)
        await self._expenses.replace_charges(expense.id, charges)
        await self._db.commit()
        loaded = await self._expenses.get_by_id_for_user(expense.id, user_id)
        assert loaded is not None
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
        status: str | None = None,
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
            status=status,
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
        tag_ids = await self._validate_category_and_tags(
            user_id,
            payload.category_id,
            payload.tag_ids,
            allow_deleted_category_id=expense.category_id,
        )
        preview, base_ars, charges_ars, total_ars, exchange_rate, selected_rules = (
            await self._compute_amounts(
                user_id,
                ExpensePreviewRequest(
                    amount=payload.amount,
                    currency=payload.currency,
                    payment_method=payload.payment_method,
                    expense_origin=payload.expense_origin,
                    usd_settlement=payload.usd_settlement,
                    expense_date=payload.expense_date,
                    manual_exchange_rate=payload.manual_exchange_rate,
                    enabled_charge_rule_ids=payload.enabled_charge_rule_ids,
                ),
            )
        )

        expense.category_id = payload.category_id
        expense.card_id = payload.card_id if payload.payment_method == "credit_card" else None
        expense.concept = payload.concept.strip()
        expense.amount = round_money(payload.amount)
        expense.currency = payload.currency
        expense.payment_method = payload.payment_method
        expense.expense_origin = payload.expense_origin if payload.currency == "USD" else None
        expense.usd_settlement = payload.usd_settlement if payload.currency == "USD" else None
        expense.expense_date = payload.expense_date
        expense.exchange_rate = exchange_rate
        expense.quote_kind = preview.quote_kind
        expense.rate_side = preview.rate_side
        expense.rate_source = preview.rate_source
        expense.rate_date = preview.rate_date
        expense.is_manual_rate = preview.is_manual_rate
        expense.base_amount_ars = base_ars
        expense.charges_ars = charges_ars
        expense.total_ars = total_ars
        expense.notes = payload.notes.strip() if payload.notes else None

        await self._expenses.replace_tags(expense.id, tag_ids)
        charges = self._build_charge_entities(expense.id, preview, selected_rules)
        await self._expenses.replace_charges(expense.id, charges)
        await self._db.commit()
        loaded = await self._expenses.get_by_id_for_user(expense.id, user_id)
        assert loaded is not None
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
        await self._expenses.soft_delete(expense, utc_now())
        await self._db.commit()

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

        return await self.create_expense(
            user_id,
            ExpenseCreateRequest(
                concept=source.concept,
                amount=source.amount,
                currency=source.currency,  # type: ignore[arg-type]
                payment_method=source.payment_method,  # type: ignore[arg-type]
                category_id=active_category_id,
                card_id=source.card_id,
                tag_ids=active_tag_ids,
                expense_origin=source.expense_origin,  # type: ignore[arg-type]
                usd_settlement=source.usd_settlement,  # type: ignore[arg-type]
                expense_date=today_ar(),
                manual_exchange_rate=source.exchange_rate if source.currency == "USD" else None,
                enabled_charge_rule_ids=enabled_rule_ids if enabled_rule_ids else None,
                notes=source.notes,
            ),
        )
