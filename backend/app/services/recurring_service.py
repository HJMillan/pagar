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
    PERCENTAGE_QUANT,
    format_decimal_str,
    round_money,
    today_ar,
)
from app.core.observability import capture_exception
from app.models.recurring_expense import RecurringExpense
from app.repositories.card_repository import CardRepository
from app.repositories.category_repository import CategoryRepository
from app.repositories.expense_repository import ExpenseRepository, RecurringCycle
from app.repositories.recurring_repository import RecurringRepository
from app.schemas.expense import ExpenseCategorySummary, ExpenseCreateRequest
from app.schemas.recurring import (
    ProcessRecurringErrorItem,
    ProcessRecurringResponse,
    RecurringExpenseCreateRequest,
    RecurringExpenseResponse,
    RecurringExpenseUpdateRequest,
    RecurringGenerateRequest,
    RecurringGenerateResponse,
    RecurringPriceChange,
)
from app.services.expense_service import ExpenseService, _validate_currency_fields
from app.services.recurring_calculator import (
    compute_days_until,
    compute_next_due_date,
    evaluate_due_status,
)


def _to_category_summary(recurring: RecurringExpense) -> ExpenseCategorySummary | None:
    if recurring.category is None:
        return None
    return ExpenseCategorySummary(
        id=recurring.category.id,
        name=recurring.category.name,
        color_token=recurring.category.color_token,
        icon=recurring.category.icon,
        is_deleted=recurring.category.deleted_at is not None,
    )


def _to_price_change(cycles: Sequence[RecurringCycle]) -> RecurringPriceChange | None:
    """Compare the last two cycles, latest first."""
    if len(cycles) < 2:
        return None
    current, previous = cycles
    if current.currency != previous.currency or current.amount == previous.amount:
        return None
    change = (current.amount - previous.amount) / previous.amount * Decimal("100")
    return RecurringPriceChange(
        previous_amount=format_decimal_str(previous.amount),
        current_amount=format_decimal_str(current.amount),
        change_percentage=format_decimal_str(change, PERCENTAGE_QUANT),
        due_date=current.due_date,
    )


def _to_recurring_response(
    recurring: RecurringExpense, *, cycles: Sequence[RecurringCycle]
) -> RecurringExpenseResponse:
    today = today_ar()
    days_until = compute_days_until(recurring.next_due_date, today)
    due_status = evaluate_due_status(
        due_date=recurring.next_due_date,
        today=today,
        remind_days_before=recurring.remind_days_before,
        is_completed=not recurring.active,
    )
    return RecurringExpenseResponse(
        id=recurring.id,
        concept=recurring.concept,
        kind=recurring.kind,  # type: ignore[arg-type]
        amount=format_decimal_str(recurring.amount, MONEY_QUANT),
        currency=recurring.currency,  # type: ignore[arg-type]
        payment_method=recurring.payment_method,  # type: ignore[arg-type]
        category_id=recurring.category_id,
        category=_to_category_summary(recurring),
        card_id=recurring.card_id,
        card_name=recurring.card.name if recurring.card is not None else None,
        expense_origin=recurring.expense_origin,  # type: ignore[arg-type]
        usd_settlement=recurring.usd_settlement,  # type: ignore[arg-type]
        frequency=recurring.frequency,  # type: ignore[arg-type]
        day_of_month=recurring.day_of_month,
        start_date=recurring.start_date,
        next_due_date=recurring.next_due_date,
        end_date=recurring.end_date,
        auto_create=recurring.auto_create,
        remind_days_before=recurring.remind_days_before,
        active=recurring.active,
        last_generated_date=recurring.last_generated_date,
        due_status=due_status,
        days_until_due=days_until,
        price_change=_to_price_change(cycles),
        notes=recurring.notes,
        created_at=recurring.created_at,
        updated_at=recurring.updated_at,
    )


class RecurringService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._recurring = RecurringRepository(db)
        self._expenses = ExpenseRepository(db)
        self._categories = CategoryRepository(db)
        self._cards = CardRepository(db)

    async def _validate_references(
        self,
        *,
        user_id: UUID,
        category_id: UUID | None,
        card_id: UUID | None,
        payment_method: str,
        allow_deleted_category_id: UUID | None = None,
        allow_deleted_card_id: UUID | None = None,
    ) -> None:
        if category_id is not None:
            cat = await self._categories.get_by_id_for_user(
                category_id,
                user_id,
                include_deleted=(allow_deleted_category_id == category_id),
            )
            if cat is None:
                raise AppError(
                    code=ErrorCode.COMMON_NOT_FOUND,
                    message="Categoría no encontrada.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )

        if payment_method == "credit_card" and card_id is not None:
            card = await self._cards.get_by_id_for_user(
                card_id,
                user_id,
                include_deleted=(allow_deleted_card_id == card_id),
            )
            if card is None:
                raise AppError(
                    code=ErrorCode.COMMON_NOT_FOUND,
                    message="Tarjeta no encontrada.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )

    def _validate_dates(
        self, *, start_date: date, next_due_date: date, end_date: date | None
    ) -> None:
        if end_date is not None and end_date < start_date:
            raise AppError(
                code=ErrorCode.COMMON_VALIDATION_ERROR,
                message="La fecha de fin no puede ser anterior a la fecha de inicio.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        if end_date is not None and next_due_date > end_date:
            raise AppError(
                code=ErrorCode.COMMON_VALIDATION_ERROR,
                message="El próximo vencimiento no puede superar la fecha de fin.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )

    def _advance_cycle(self, recurring: RecurringExpense) -> None:
        next_due = compute_next_due_date(
            recurring.next_due_date, recurring.frequency, recurring.day_of_month
        )
        recurring.next_due_date = next_due
        if recurring.end_date is not None and next_due > recurring.end_date:
            recurring.active = False

    async def list_recurring(
        self,
        *,
        user_id: UUID,
        active: bool | None = None,
        kind: str | None = None,
        currency: str | None = None,
    ) -> list[RecurringExpenseResponse]:
        items = await self._recurring.list_by_user(
            user_id, active=active, kind=kind, currency=currency
        )
        cycles = await self._expenses.list_last_two_cycles([item.id for item in items], user_id)
        return [_to_recurring_response(item, cycles=cycles.get(item.id, [])) for item in items]

    async def _respond(self, recurring: RecurringExpense) -> RecurringExpenseResponse:
        cycles = await self._expenses.list_last_two_cycles([recurring.id], recurring.user_id)
        return _to_recurring_response(recurring, cycles=cycles.get(recurring.id, []))

    async def create_recurring(
        self, user_id: UUID, payload: RecurringExpenseCreateRequest
    ) -> RecurringExpenseResponse:
        _validate_currency_fields(
            currency=payload.currency,
            payment_method=payload.payment_method,
            card_id=payload.card_id,
            expense_origin=payload.expense_origin,
            usd_settlement=payload.usd_settlement,
            require_card=True,
        )
        next_due = payload.next_due_date or payload.start_date
        self._validate_dates(
            start_date=payload.start_date,
            next_due_date=next_due,
            end_date=payload.end_date,
        )
        await self._validate_references(
            user_id=user_id,
            category_id=payload.category_id,
            card_id=payload.card_id,
            payment_method=payload.payment_method,
        )

        day_of_month = payload.day_of_month
        if day_of_month is None and payload.frequency in (
            "monthly",
            "quarterly",
            "semiannual",
            "annual",
        ):
            day_of_month = next_due.day

        recurring = RecurringExpense(
            user_id=user_id,
            category_id=payload.category_id,
            card_id=payload.card_id if payload.payment_method == "credit_card" else None,
            concept=payload.concept.strip(),
            kind=payload.kind,
            amount=round_money(payload.amount),
            currency=payload.currency,
            payment_method=payload.payment_method,
            expense_origin=payload.expense_origin if payload.currency == "USD" else None,
            usd_settlement=payload.usd_settlement if payload.currency == "USD" else None,
            frequency=payload.frequency,
            day_of_month=day_of_month,
            start_date=payload.start_date,
            next_due_date=next_due,
            end_date=payload.end_date,
            auto_create=payload.auto_create,
            remind_days_before=payload.remind_days_before,
            active=payload.active,
            notes=payload.notes.strip() if payload.notes else None,
        )
        await self._recurring.create(recurring)
        await self._db.commit()
        loaded = await self._recurring.get_by_id_for_user(recurring.id, user_id)
        if loaded is None:
            raise AppError(
                code=ErrorCode.COMMON_INTERNAL_ERROR,
                message="No se pudo recargar el gasto recurrente.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return await self._respond(loaded)

    async def update_recurring(
        self,
        user_id: UUID,
        recurring_id: UUID,
        payload: RecurringExpenseUpdateRequest,
    ) -> RecurringExpenseResponse:
        recurring = await self._recurring.get_by_id_for_user(recurring_id, user_id)
        if recurring is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Gasto recurrente no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        _validate_currency_fields(
            currency=payload.currency,
            payment_method=payload.payment_method,
            card_id=payload.card_id,
            expense_origin=payload.expense_origin,
            usd_settlement=payload.usd_settlement,
            require_card=True,
        )
        self._validate_dates(
            start_date=payload.start_date,
            next_due_date=payload.next_due_date,
            end_date=payload.end_date,
        )
        await self._validate_references(
            user_id=user_id,
            category_id=payload.category_id,
            card_id=payload.card_id,
            payment_method=payload.payment_method,
            allow_deleted_category_id=recurring.category_id,
            allow_deleted_card_id=recurring.card_id,
        )

        day_of_month = payload.day_of_month
        if day_of_month is None and payload.frequency in (
            "monthly",
            "quarterly",
            "semiannual",
            "annual",
        ):
            day_of_month = payload.next_due_date.day

        recurring.concept = payload.concept.strip()
        recurring.kind = payload.kind
        recurring.amount = round_money(payload.amount)
        recurring.currency = payload.currency
        recurring.payment_method = payload.payment_method
        recurring.category_id = payload.category_id
        recurring.card_id = payload.card_id if payload.payment_method == "credit_card" else None
        recurring.expense_origin = payload.expense_origin if payload.currency == "USD" else None
        recurring.usd_settlement = payload.usd_settlement if payload.currency == "USD" else None
        recurring.frequency = payload.frequency
        recurring.day_of_month = day_of_month
        recurring.start_date = payload.start_date
        recurring.next_due_date = payload.next_due_date
        recurring.end_date = payload.end_date
        recurring.auto_create = payload.auto_create
        recurring.remind_days_before = payload.remind_days_before
        recurring.active = payload.active
        recurring.notes = payload.notes.strip() if payload.notes else None

        await self._db.commit()
        loaded = await self._recurring.get_by_id_for_user(recurring.id, user_id)
        if loaded is None:
            raise AppError(
                code=ErrorCode.COMMON_INTERNAL_ERROR,
                message="No se pudo recargar el gasto recurrente.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return await self._respond(loaded)

    async def delete_recurring(self, user_id: UUID, recurring_id: UUID) -> None:
        recurring = await self._recurring.get_by_id_for_user(recurring_id, user_id)
        if recurring is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Gasto recurrente no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        await self._recurring.soft_delete(recurring, utc_now())
        await self._db.commit()

    async def _generate_single_cycle(
        self,
        *,
        user_id: UUID,
        recurring: RecurringExpense,
        payload: RecurringGenerateRequest,
        commit: bool,
    ) -> RecurringGenerateResponse:
        if not recurring.active:
            raise AppError(
                code=ErrorCode.RECURRING_INACTIVE,
                message="Este gasto recurrente está inactivo.",
                status_code=status.HTTP_409_CONFLICT,
            )

        due_date = recurring.next_due_date
        already_exists = await self._recurring.exists_expense_for_due_date(
            recurring.id, due_date, user_id
        )
        if already_exists:
            raise AppError(
                code=ErrorCode.RECURRING_ALREADY_GENERATED,
                message="Ya existe un gasto generado para este ciclo de vencimiento.",
                status_code=status.HTTP_409_CONFLICT,
                details={"recurring_due_date": due_date.isoformat()},
            )

        effective_amount = round_money(
            payload.amount if payload.amount is not None else recurring.amount
        )
        effective_date = payload.expense_date or due_date
        effective_notes = (
            payload.notes.strip()
            if payload.notes is not None and payload.notes.strip()
            else recurring.notes
        )

        expense_service = ExpenseService(self._db)
        expense_response = await expense_service.create_expense(
            user_id,
            ExpenseCreateRequest(
                concept=recurring.concept,
                amount=effective_amount,
                currency=recurring.currency,  # type: ignore[arg-type]
                payment_method=recurring.payment_method,  # type: ignore[arg-type]
                category_id=recurring.category_id,
                card_id=recurring.card_id,
                tag_ids=[],
                expense_origin=recurring.expense_origin,  # type: ignore[arg-type]
                usd_settlement=recurring.usd_settlement,  # type: ignore[arg-type]
                expense_date=effective_date,
                manual_exchange_rate=payload.manual_exchange_rate,
                notes=effective_notes,
            ),
            recurring_expense_id=recurring.id,
            recurring_due_date=due_date,
            commit=False,
        )

        recurring.last_generated_date = due_date
        self._advance_cycle(recurring)
        await self._db.flush()

        if commit:
            await self._db.commit()

        loaded = await self._recurring.get_by_id_for_user(recurring.id, user_id)
        if loaded is None:
            raise AppError(
                code=ErrorCode.COMMON_INTERNAL_ERROR,
                message="No se pudo recargar el gasto recurrente.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return RecurringGenerateResponse(
            expense=expense_response,
            recurring=await self._respond(loaded),
        )

    async def generate_expense(
        self,
        user_id: UUID,
        recurring_id: UUID,
        payload: RecurringGenerateRequest,
    ) -> RecurringGenerateResponse:
        recurring = await self._recurring.get_by_id_for_user(recurring_id, user_id)
        if recurring is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Gasto recurrente no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return await self._generate_single_cycle(
            user_id=user_id,
            recurring=recurring,
            payload=payload,
            commit=True,
        )

    async def skip_cycle(
        self, user_id: UUID, recurring_id: UUID
    ) -> RecurringExpenseResponse:
        recurring = await self._recurring.get_by_id_for_user(recurring_id, user_id)
        if recurring is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Gasto recurrente no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if not recurring.active:
            raise AppError(
                code=ErrorCode.RECURRING_INACTIVE,
                message="Este gasto recurrente está inactivo.",
                status_code=status.HTTP_409_CONFLICT,
            )
        self._advance_cycle(recurring)
        await self._db.commit()
        loaded = await self._recurring.get_by_id_for_user(recurring.id, user_id)
        if loaded is None:
            raise AppError(
                code=ErrorCode.COMMON_INTERNAL_ERROR,
                message="No se pudo recargar el gasto recurrente.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return await self._respond(loaded)

    async def process_due_auto_recurring(
        self, *, as_of: date | None = None, max_cycles_per_rule: int = 12
    ) -> ProcessRecurringResponse:
        target_date = as_of or today_ar()
        due_rules = await self._recurring.list_due_for_auto_create(target_date)
        created_count = 0
        skipped_count = 0
        failed_count = 0
        errors: list[ProcessRecurringErrorItem] = []

        for rule in due_rules:
            # Read up front: a rolled back savepoint can expire the rule's attributes.
            rule_id, rule_concept = rule.id, rule.concept
            for _ in range(max_cycles_per_rule):
                if not rule.active or rule.next_due_date > target_date:
                    break
                due_date = rule.next_due_date
                already_exists = await self._recurring.exists_expense_for_due_date(
                    rule.id, due_date, rule.user_id
                )
                if already_exists:
                    rule.last_generated_date = due_date
                    self._advance_cycle(rule)
                    await self._db.flush()
                    skipped_count += 1
                    continue

                try:
                    async with self._db.begin_nested():
                        await self._generate_single_cycle(
                            user_id=rule.user_id,
                            recurring=rule,
                            payload=RecurringGenerateRequest(),
                            commit=False,
                        )
                    created_count += 1
                except AppError as exc:
                    failed_count += 1
                    errors.append(
                        ProcessRecurringErrorItem(
                            recurring_id=rule_id,
                            concept=rule_concept,
                            error_code=exc.code.value,
                            message=exc.message,
                        )
                    )
                    break
                except Exception as exc:  # noqa: BLE001
                    # One user's rule must never stop everybody else's.
                    capture_exception(exc, tags={"job": "process_recurring_rule"})
                    failed_count += 1
                    errors.append(
                        ProcessRecurringErrorItem(
                            recurring_id=rule_id,
                            concept=rule_concept,
                            error_code=ErrorCode.COMMON_INTERNAL_ERROR.value,
                            message="No se pudo generar el gasto por un error interno.",
                        )
                    )
                    break

        await self._db.commit()
        return ProcessRecurringResponse(
            processed_date=target_date,
            created_count=created_count,
            skipped_count=skipped_count,
            failed_count=failed_count,
            errors=errors,
        )
