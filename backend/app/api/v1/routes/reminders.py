from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, verify_csrf
from app.models.user import User
from app.schemas.recurring import (
    ReminderCreateRequest,
    ReminderResponse,
    ReminderStatus,
    ReminderUpdateRequest,
)
from app.services.reminder_service import ReminderService

router = APIRouter(prefix="/reminders", tags=["reminders"])


@router.get(
    "",
    response_model=list[ReminderResponse],
    operation_id="listReminders",
)
async def list_reminders(
    status_filter: Annotated[ReminderStatus | None, Query(alias="status")] = None,
    date_from: Annotated[date | None, Query()] = None,
    date_to: Annotated[date | None, Query()] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[ReminderResponse]:
    service = ReminderService(db)
    return await service.list_reminders(
        user_id=current_user.id,
        status_filter=status_filter,
        date_from=date_from,
        date_to=date_to,
    )


@router.post(
    "",
    response_model=ReminderResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="createReminder",
)
async def create_reminder(
    payload: ReminderCreateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ReminderResponse:
    service = ReminderService(db)
    return await service.create_reminder(current_user.id, payload)


@router.put(
    "/{reminder_id}",
    response_model=ReminderResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="updateReminder",
)
async def update_reminder(
    reminder_id: UUID,
    payload: ReminderUpdateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ReminderResponse:
    service = ReminderService(db)
    return await service.update_reminder(current_user.id, reminder_id, payload)


@router.post(
    "/{reminder_id}/complete",
    response_model=ReminderResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="completeReminder",
)
async def complete_reminder(
    reminder_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ReminderResponse:
    service = ReminderService(db)
    return await service.complete_reminder(current_user.id, reminder_id)


@router.post(
    "/{reminder_id}/reopen",
    response_model=ReminderResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="reopenReminder",
)
async def reopen_reminder(
    reminder_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ReminderResponse:
    service = ReminderService(db)
    return await service.reopen_reminder(current_user.id, reminder_id)


@router.delete(
    "/{reminder_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
    operation_id="deleteReminder",
)
async def delete_reminder(
    reminder_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    service = ReminderService(db)
    await service.delete_reminder(current_user.id, reminder_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
