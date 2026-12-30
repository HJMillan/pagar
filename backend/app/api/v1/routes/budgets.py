from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, verify_csrf
from app.models.user import User
from app.schemas.budget import (
    BudgetCopyPreviousRequest,
    BudgetCopyPreviousResponse,
    BudgetCreateRequest,
    BudgetsPeriodResponse,
    BudgetStatusResponse,
    BudgetUpdateRequest,
    ViewMode,
)
from app.services.budget_service import BudgetService

router = APIRouter(prefix="/budgets", tags=["budgets"])


@router.get(
    "",
    response_model=BudgetsPeriodResponse,
    operation_id="listBudgets",
)
async def list_budgets(
    year: Annotated[int | None, Query(ge=2000, le=2100)] = None,
    month: Annotated[int | None, Query(ge=1, le=12)] = None,
    view_mode: Annotated[ViewMode | None, Query()] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> BudgetsPeriodResponse:
    service = BudgetService(db)
    return await service.list_budgets_with_progress(
        user_id=current_user.id,
        year=year,
        month=month,
        view_mode=view_mode,
    )


@router.post(
    "/copy-previous",
    response_model=BudgetCopyPreviousResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="copyPreviousBudgets",
)
async def copy_previous_budgets(
    payload: BudgetCopyPreviousRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> BudgetCopyPreviousResponse:
    service = BudgetService(db)
    return await service.copy_from_previous_month(
        user_id=current_user.id,
        payload=payload,
    )


@router.post(
    "",
    response_model=BudgetStatusResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="createBudget",
)
async def create_budget(
    payload: BudgetCreateRequest,
    view_mode: Annotated[ViewMode | None, Query()] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> BudgetStatusResponse:
    service = BudgetService(db)
    return await service.create_budget(
        user_id=current_user.id,
        payload=payload,
        view_mode=view_mode,
    )


@router.put(
    "/{budget_id}",
    response_model=BudgetStatusResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="updateBudget",
)
async def update_budget(
    budget_id: UUID,
    payload: BudgetUpdateRequest,
    view_mode: Annotated[ViewMode | None, Query()] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> BudgetStatusResponse:
    service = BudgetService(db)
    return await service.update_budget(
        budget_id=budget_id,
        user_id=current_user.id,
        payload=payload,
        view_mode=view_mode,
    )


@router.delete(
    "/{budget_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
    operation_id="deleteBudget",
)
async def delete_budget(
    budget_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    service = BudgetService(db)
    await service.delete_budget(budget_id=budget_id, user_id=current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
