from datetime import date
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.errors import AppError, ErrorCode
from app.core.money import MONEY_QUANT, format_decimal_str, round_money, today_ar
from app.models.reminder import Reminder
from app.repositories.category_repository import CategoryRepository
from app.repositories.reminder_repository import ReminderRepository
from app.schemas.expense import ExpenseCategorySummary
from app.schemas.recurring import (
    ReminderCreateRequest,
    ReminderResponse,
    ReminderUpdateRequest,
)
from app.services.recurring_calculator import compute_days_until, evaluate_due_status


def _to_category_summary(reminder: Reminder) -> ExpenseCategorySummary | None:
    if reminder.category is None:
        return None
    return ExpenseCategorySummary(
        id=reminder.category.id,
        name=reminder.category.name,
        color_token=reminder.category.color_token,
        icon=reminder.category.icon,
        is_deleted=reminder.category.deleted_at is not None,
    )


def _to_reminder_response(
    reminder: Reminder, *, reference_today: date | None = None
) -> ReminderResponse:
    today = reference_today or today_ar()
    is_done = reminder.status in ("completed", "dismissed")
    return ReminderResponse(
        id=reminder.id,
        title=reminder.title,
        due_date=reminder.due_date,
        amount=(
            format_decimal_str(reminder.amount, MONEY_QUANT)
            if reminder.amount is not None
            else None
        ),
        currency=reminder.currency,  # type: ignore[arg-type]
        category_id=reminder.category_id,
        category=_to_category_summary(reminder),
        remind_days_before=reminder.remind_days_before,
        status=reminder.status,  # type: ignore[arg-type]
        due_status=evaluate_due_status(
            due_date=reminder.due_date,
            today=today,
            remind_days_before=reminder.remind_days_before,
            is_completed=is_done,
        ),
        days_until_due=compute_days_until(reminder.due_date, today),
        completed_at=reminder.completed_at,
        notes=reminder.notes,
        created_at=reminder.created_at,
        updated_at=reminder.updated_at,
    )


class ReminderService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._reminders = ReminderRepository(db)
        self._categories = CategoryRepository(db)

    async def _validate_category(
        self,
        user_id: UUID,
        category_id: UUID | None,
        *,
        allow_deleted_category_id: UUID | None = None,
    ) -> None:
        if category_id is None:
            return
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

    async def list_reminders(
        self,
        *,
        user_id: UUID,
        status_filter: str | None = None,
        date_from: date | None = None,
        date_to: date | None = None,
    ) -> list[ReminderResponse]:
        items = await self._reminders.list_by_user(
            user_id, status=status_filter, date_from=date_from, date_to=date_to
        )
        today = today_ar()
        return [_to_reminder_response(item, reference_today=today) for item in items]

    async def create_reminder(
        self, user_id: UUID, payload: ReminderCreateRequest
    ) -> ReminderResponse:
        await self._validate_category(user_id, payload.category_id)
        reminder = Reminder(
            user_id=user_id,
            category_id=payload.category_id,
            title=payload.title.strip(),
            due_date=payload.due_date,
            amount=round_money(payload.amount) if payload.amount is not None else None,
            currency=payload.currency,
            remind_days_before=payload.remind_days_before,
            status="pending",
            notes=payload.notes.strip() if payload.notes else None,
        )
        await self._reminders.create(reminder)
        await self._db.commit()
        loaded = await self._reminders.get_by_id_for_user(reminder.id, user_id)
        if loaded is None:
            raise AppError(
                code=ErrorCode.COMMON_INTERNAL_ERROR,
                message="No se pudo recargar el recordatorio.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return _to_reminder_response(loaded)

    async def update_reminder(
        self, user_id: UUID, reminder_id: UUID, payload: ReminderUpdateRequest
    ) -> ReminderResponse:
        reminder = await self._reminders.get_by_id_for_user(reminder_id, user_id)
        if reminder is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Recordatorio no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        await self._validate_category(
            user_id, payload.category_id, allow_deleted_category_id=reminder.category_id
        )

        reminder.title = payload.title.strip()
        reminder.due_date = payload.due_date
        reminder.amount = round_money(payload.amount) if payload.amount is not None else None
        reminder.currency = payload.currency
        reminder.category_id = payload.category_id
        reminder.remind_days_before = payload.remind_days_before
        reminder.notes = payload.notes.strip() if payload.notes else None
        if payload.status is not None and payload.status != reminder.status:
            reminder.status = payload.status
            reminder.completed_at = utc_now() if payload.status == "completed" else None

        await self._db.commit()
        loaded = await self._reminders.get_by_id_for_user(reminder.id, user_id)
        if loaded is None:
            raise AppError(
                code=ErrorCode.COMMON_INTERNAL_ERROR,
                message="No se pudo recargar el recordatorio.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return _to_reminder_response(loaded)

    async def complete_reminder(
        self, user_id: UUID, reminder_id: UUID
    ) -> ReminderResponse:
        reminder = await self._reminders.get_by_id_for_user(reminder_id, user_id)
        if reminder is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Recordatorio no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if reminder.status == "completed":
            raise AppError(
                code=ErrorCode.REMINDER_INVALID_TRANSITION,
                message="Este recordatorio ya está completado.",
                status_code=status.HTTP_409_CONFLICT,
            )
        reminder.status = "completed"
        reminder.completed_at = utc_now()
        await self._db.commit()
        loaded = await self._reminders.get_by_id_for_user(reminder.id, user_id)
        if loaded is None:
            raise AppError(
                code=ErrorCode.COMMON_INTERNAL_ERROR,
                message="No se pudo recargar el recordatorio.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return _to_reminder_response(loaded)

    async def reopen_reminder(
        self, user_id: UUID, reminder_id: UUID
    ) -> ReminderResponse:
        reminder = await self._reminders.get_by_id_for_user(reminder_id, user_id)
        if reminder is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Recordatorio no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if reminder.status == "pending":
            raise AppError(
                code=ErrorCode.REMINDER_INVALID_TRANSITION,
                message="Este recordatorio ya está pendiente.",
                status_code=status.HTTP_409_CONFLICT,
            )
        reminder.status = "pending"
        reminder.completed_at = None
        await self._db.commit()
        loaded = await self._reminders.get_by_id_for_user(reminder.id, user_id)
        if loaded is None:
            raise AppError(
                code=ErrorCode.COMMON_INTERNAL_ERROR,
                message="No se pudo recargar el recordatorio.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return _to_reminder_response(loaded)

    async def delete_reminder(self, user_id: UUID, reminder_id: UUID) -> None:
        reminder = await self._reminders.get_by_id_for_user(reminder_id, user_id)
        if reminder is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Recordatorio no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        await self._reminders.soft_delete(reminder, utc_now())
        await self._db.commit()
