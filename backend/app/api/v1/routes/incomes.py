from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import enforce_rate_limit, get_current_user, verify_csrf
from app.models.user import User
from app.schemas.expense import Currency
from app.schemas.income import (
    IncomeCreateRequest,
    IncomePreviewRequest,
    IncomePreviewResponse,
    IncomeResponse,
    IncomeSourceType,
    IncomeUpdateRequest,
    MonthlyBalanceResponse,
    PaginatedIncomesResponse,
    ViewMode,
)
from app.services.income_service import IncomeService

router = APIRouter(prefix="/incomes", tags=["incomes"])

_preview_rate_limit = enforce_rate_limit(
    scope="income_preview",
    max_requests_getter=lambda s: s.rate_limit_preview_max,
    window_seconds_getter=lambda s: s.rate_limit_preview_window_seconds,
    by_user=True,
)


@router.get(
    "/balance",
    response_model=MonthlyBalanceResponse,
    operation_id="getMonthlyBalance",
)
async def get_monthly_balance(
    year: Annotated[int | None, Query(ge=2000, le=2100)] = None,
    month: Annotated[int | None, Query(ge=1, le=12)] = None,
    view_mode: Annotated[ViewMode | None, Query()] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> MonthlyBalanceResponse:
    service = IncomeService(db)
    return await service.get_monthly_balance(
        user_id=current_user.id,
        year=year,
        month=month,
        view_mode=view_mode,
    )


@router.post(
    "/preview",
    response_model=IncomePreviewResponse,
    dependencies=[Depends(verify_csrf), Depends(_preview_rate_limit)],
    operation_id="previewIncome",
)
async def preview_income(
    payload: IncomePreviewRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> IncomePreviewResponse:
    service = IncomeService(db)
    return await service.preview_income(user_id=current_user.id, payload=payload)


@router.get(
    "",
    response_model=PaginatedIncomesResponse,
    operation_id="listIncomes",
)
async def list_incomes(
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    date_from: date | None = None,
    date_to: date | None = None,
    year: Annotated[int | None, Query(ge=2000, le=2100)] = None,
    month: Annotated[int | None, Query(ge=1, le=12)] = None,
    currency: Currency | None = None,
    source_type: IncomeSourceType | None = None,
    search: Annotated[str | None, Query(max_length=160)] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> PaginatedIncomesResponse:
    service = IncomeService(db)
    return await service.list_incomes(
        user_id=current_user.id,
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


@router.post(
    "",
    response_model=IncomeResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="createIncome",
)
async def create_income(
    payload: IncomeCreateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> IncomeResponse:
    service = IncomeService(db)
    return await service.create_income(user_id=current_user.id, payload=payload)


@router.put(
    "/{income_id}",
    response_model=IncomeResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="updateIncome",
)
async def update_income(
    income_id: UUID,
    payload: IncomeUpdateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> IncomeResponse:
    service = IncomeService(db)
    return await service.update_income(
        income_id=income_id,
        user_id=current_user.id,
        payload=payload,
    )


@router.delete(
    "/{income_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
    operation_id="deleteIncome",
)
async def delete_income(
    income_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    service = IncomeService(db)
    await service.delete_income(income_id=income_id, user_id=current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
