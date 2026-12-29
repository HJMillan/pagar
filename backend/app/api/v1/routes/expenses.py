from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, verify_csrf
from app.models.user import User
from app.schemas.expense import (
    Currency,
    ExpenseCreateRequest,
    ExpenseOrigin,
    ExpensePreviewRequest,
    ExpensePreviewResponse,
    ExpenseResponse,
    ExpenseStatus,
    ExpenseUpdateRequest,
    PaginatedExpensesResponse,
    PaymentMethod,
    UsdSettlement,
)
from app.services.expense_service import ExpenseService

router = APIRouter(prefix="/expenses", tags=["expenses"])


@router.get("", response_model=PaginatedExpensesResponse, operation_id="listExpenses")
async def list_expenses(
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    date_from: Annotated[date | None, Query()] = None,
    date_to: Annotated[date | None, Query()] = None,
    year: Annotated[int | None, Query(ge=2000, le=2100)] = None,
    month: Annotated[int | None, Query(ge=1, le=12)] = None,
    category_id: Annotated[UUID | None, Query()] = None,
    tag_id: Annotated[UUID | None, Query()] = None,
    currency: Annotated[Currency | None, Query()] = None,
    payment_method: Annotated[PaymentMethod | None, Query()] = None,
    expense_origin: Annotated[ExpenseOrigin | None, Query()] = None,
    usd_settlement: Annotated[UsdSettlement | None, Query()] = None,
    card_id: Annotated[UUID | None, Query()] = None,
    statement_id: Annotated[UUID | None, Query()] = None,
    status_filter: Annotated[ExpenseStatus | None, Query(alias="status")] = None,
    search: Annotated[str | None, Query(max_length=160)] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> PaginatedExpensesResponse:
    service = ExpenseService(db)
    return await service.list_expenses(
        user_id=current_user.id,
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
        status=status_filter,
        search=search,
    )


@router.post(
    "/preview",
    response_model=ExpensePreviewResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="previewExpense",
)
async def preview_expense(
    payload: ExpensePreviewRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ExpensePreviewResponse:
    service = ExpenseService(db)
    return await service.preview_expense(current_user.id, payload)


@router.post(
    "",
    response_model=ExpenseResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="createExpense",
)
async def create_expense(
    payload: ExpenseCreateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ExpenseResponse:
    service = ExpenseService(db)
    return await service.create_expense(current_user.id, payload)


@router.get("/{expense_id}", response_model=ExpenseResponse, operation_id="getExpense")
async def get_expense(
    expense_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ExpenseResponse:
    service = ExpenseService(db)
    return await service.get_expense(expense_id, current_user.id)


@router.put(
    "/{expense_id}",
    response_model=ExpenseResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="updateExpense",
)
async def update_expense(
    expense_id: UUID,
    payload: ExpenseUpdateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ExpenseResponse:
    service = ExpenseService(db)
    return await service.update_expense(expense_id, current_user.id, payload)


@router.delete(
    "/{expense_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
    operation_id="deleteExpense",
)
async def delete_expense(
    expense_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    service = ExpenseService(db)
    await service.delete_expense(expense_id, current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{expense_id}/repeat",
    response_model=ExpenseResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="repeatExpense",
)
async def repeat_expense(
    expense_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ExpenseResponse:
    service = ExpenseService(db)
    return await service.repeat_expense(expense_id, current_user.id)
