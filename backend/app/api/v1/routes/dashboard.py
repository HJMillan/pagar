from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.schemas.analytics import DashboardSummaryResponse, ViewMode
from app.services.analytics_service import AnalyticsService

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get(
    "/summary",
    response_model=DashboardSummaryResponse,
    operation_id="getDashboardSummary",
)
async def get_dashboard_summary(
    year: Annotated[int | None, Query(ge=2000, le=2100)] = None,
    month: Annotated[int | None, Query(ge=1, le=12)] = None,
    view_mode: Annotated[ViewMode | None, Query()] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> DashboardSummaryResponse:
    service = AnalyticsService(db)
    return await service.get_dashboard_summary(
        user_id=current_user.id,
        year=year,
        month=month,
        view_mode=view_mode,
    )
