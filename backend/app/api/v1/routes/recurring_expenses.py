from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, verify_csrf
from app.models.user import User
from app.schemas.expense import Currency
from app.schemas.recurring import (
    RecurringExpenseCreateRequest,
    RecurringExpenseResponse,
    RecurringExpenseUpdateRequest,
    RecurringGenerateRequest,
    RecurringGenerateResponse,
    RecurringKind,
)
from app.services.recurring_service import RecurringService

router = APIRouter(prefix="/recurring-expenses", tags=["recurring-expenses"])


@router.get(
    "",
    response_model=list[RecurringExpenseResponse],
    operation_id="listRecurringExpenses",
)
async def list_recurring_expenses(
    active: Annotated[bool | None, Query()] = None,
    kind: Annotated[RecurringKind | None, Query()] = None,
    currency: Annotated[Currency | None, Query()] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[RecurringExpenseResponse]:
    service = RecurringService(db)
    return await service.list_recurring(
        user_id=current_user.id,
        active=active,
        kind=kind,
        currency=currency,
    )


@router.post(
    "",
    response_model=RecurringExpenseResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="createRecurringExpense",
)
async def create_recurring_expense(
    payload: RecurringExpenseCreateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> RecurringExpenseResponse:
    service = RecurringService(db)
    return await service.create_recurring(current_user.id, payload)


@router.put(
    "/{recurring_id}",
    response_model=RecurringExpenseResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="updateRecurringExpense",
)
async def update_recurring_expense(
    recurring_id: UUID,
    payload: RecurringExpenseUpdateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> RecurringExpenseResponse:
    service = RecurringService(db)
    return await service.update_recurring(current_user.id, recurring_id, payload)


@router.delete(
    "/{recurring_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
    operation_id="deleteRecurringExpense",
)
async def delete_recurring_expense(
    recurring_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    service = RecurringService(db)
    await service.delete_recurring(current_user.id, recurring_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{recurring_id}/generate",
    response_model=RecurringGenerateResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="generateRecurringExpense",
)
async def generate_recurring_expense(
    recurring_id: UUID,
    payload: RecurringGenerateRequest | None = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> RecurringGenerateResponse:
    service = RecurringService(db)
    return await service.generate_expense(
        current_user.id,
        recurring_id,
        payload or RecurringGenerateRequest(),
    )


@router.post(
    "/{recurring_id}/skip",
    response_model=RecurringExpenseResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="skipRecurringExpenseCycle",
)
async def skip_recurring_expense_cycle(
    recurring_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> RecurringExpenseResponse:
    service = RecurringService(db)
    return await service.skip_cycle(current_user.id, recurring_id)
