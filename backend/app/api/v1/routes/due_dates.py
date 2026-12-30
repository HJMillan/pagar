from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.schemas.recurring import DueAlertsSummaryResponse, DueCalendarResponse
from app.services.due_calendar_service import DueCalendarService

router = APIRouter(prefix="/due-dates", tags=["due-dates"])


@router.get(
    "",
    response_model=DueCalendarResponse,
    operation_id="getDueDatesCalendar",
)
async def get_due_dates_calendar(
    year: Annotated[int | None, Query(ge=2000, le=2100)] = None,
    month: Annotated[int | None, Query(ge=1, le=12)] = None,
    include_completed: Annotated[bool, Query()] = False,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> DueCalendarResponse:
    service = DueCalendarService(db)
    return await service.get_calendar(
        user_id=current_user.id,
        year=year,
        month=month,
        include_completed=include_completed,
    )


@router.get(
    "/alerts",
    response_model=DueAlertsSummaryResponse,
    operation_id="getDueDatesAlerts",
)
async def get_due_dates_alerts(
    limit: Annotated[int, Query(ge=1, le=25)] = 6,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> DueAlertsSummaryResponse:
    service = DueCalendarService(db)
    return await service.get_alerts_summary(user_id=current_user.id, limit=limit)
