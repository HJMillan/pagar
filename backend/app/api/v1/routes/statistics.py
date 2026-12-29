from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.schemas.analytics import StatisticsResponse, ViewMode
from app.schemas.expense import Currency, ExpenseOrigin, PaymentMethod
from app.services.analytics_service import AnalyticsService

router = APIRouter(prefix="/statistics", tags=["statistics"])


@router.get(
    "",
    response_model=StatisticsResponse,
    operation_id="getStatistics",
)
async def get_statistics(
    date_from: Annotated[date | None, Query()] = None,
    date_to: Annotated[date | None, Query()] = None,
    category_id: Annotated[UUID | None, Query()] = None,
    currency: Annotated[Currency | None, Query()] = None,
    payment_method: Annotated[PaymentMethod | None, Query()] = None,
    expense_origin: Annotated[ExpenseOrigin | None, Query()] = None,
    card_id: Annotated[UUID | None, Query()] = None,
    search: Annotated[str | None, Query(max_length=160)] = None,
    view_mode: Annotated[ViewMode | None, Query()] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> StatisticsResponse:
    service = AnalyticsService(db)
    return await service.get_statistics(
        user_id=current_user.id,
        view_mode=view_mode,
        date_from=date_from,
        date_to=date_to,
        category_id=category_id,
        currency=currency,
        payment_method=payment_method,
        expense_origin=expense_origin,
        card_id=card_id,
        search=search,
    )
