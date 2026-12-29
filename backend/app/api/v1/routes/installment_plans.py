from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, verify_csrf
from app.models.user import User
from app.schemas.installment_plan import (
    InstallmentPlanCreateRequest,
    InstallmentPlanDetailResponse,
    InstallmentPlanResponse,
    InstallmentPlanStatus,
    MonthlyCommitmentResponse,
)
from app.services.installment_plan_service import InstallmentPlanService

router = APIRouter(prefix="/installment-plans", tags=["installment-plans"])


@router.get(
    "",
    response_model=list[InstallmentPlanResponse],
    operation_id="listInstallmentPlans",
)
async def list_installment_plans(
    card_id: Annotated[UUID | None, Query()] = None,
    status_filter: Annotated[InstallmentPlanStatus | None, Query(alias="status")] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[InstallmentPlanResponse]:
    service = InstallmentPlanService(db)
    return await service.list_plans(
        user_id=current_user.id,
        card_id=card_id,
        status_filter=status_filter,
    )


@router.get(
    "/commitments",
    response_model=list[MonthlyCommitmentResponse],
    operation_id="getInstallmentCommitments",
)
async def get_installment_commitments(
    card_id: Annotated[UUID | None, Query()] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[MonthlyCommitmentResponse]:
    service = InstallmentPlanService(db)
    return await service.get_commitments(user_id=current_user.id, card_id=card_id)


@router.post(
    "",
    response_model=InstallmentPlanDetailResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="createInstallmentPlan",
)
async def create_installment_plan(
    payload: InstallmentPlanCreateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> InstallmentPlanDetailResponse:
    service = InstallmentPlanService(db)
    return await service.create_plan(current_user.id, payload)


@router.get(
    "/{plan_id}",
    response_model=InstallmentPlanDetailResponse,
    operation_id="getInstallmentPlan",
)
async def get_installment_plan(
    plan_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> InstallmentPlanDetailResponse:
    service = InstallmentPlanService(db)
    return await service.get_plan_detail(plan_id, current_user.id)


@router.post(
    "/{plan_id}/cancel",
    response_model=InstallmentPlanDetailResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="cancelInstallmentPlan",
)
async def cancel_installment_plan(
    plan_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> InstallmentPlanDetailResponse:
    service = InstallmentPlanService(db)
    return await service.cancel_plan(plan_id, current_user.id)
