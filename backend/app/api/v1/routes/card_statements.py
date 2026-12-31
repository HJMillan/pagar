from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, verify_csrf
from app.models.user import User
from app.schemas.card_statement import (
    CardStatementConfirmRequest,
    CardStatementDetailResponse,
    CardStatementResponse,
    StatementExpenseConfirmRequest,
    StatementStatus,
)
from app.services.card_statement_service import CardStatementService

router = APIRouter(prefix="/card-statements", tags=["card-statements"])


@router.get(
    "",
    response_model=list[CardStatementResponse],
    operation_id="listCardStatements",
)
async def list_card_statements(
    card_id: Annotated[UUID | None, Query()] = None,
    year: Annotated[int | None, Query(ge=2000, le=2100)] = None,
    month: Annotated[int | None, Query(ge=1, le=12)] = None,
    status_filter: Annotated[StatementStatus | None, Query(alias="status")] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[CardStatementResponse]:
    service = CardStatementService(db)
    return await service.list_statements(
        user_id=current_user.id,
        card_id=card_id,
        year=year,
        month=month,
        status_filter=status_filter,
    )


@router.get(
    "/{statement_id}",
    response_model=CardStatementDetailResponse,
    operation_id="getCardStatement",
)
async def get_card_statement(
    statement_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> CardStatementDetailResponse:
    service = CardStatementService(db)
    return await service.get_statement_detail(statement_id, current_user.id)


@router.post(
    "/{statement_id}/confirm",
    response_model=CardStatementDetailResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="confirmCardStatement",
)
async def confirm_card_statement(
    statement_id: UUID,
    payload: CardStatementConfirmRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> CardStatementDetailResponse:
    service = CardStatementService(db)
    return await service.confirm_statement(statement_id, current_user.id, payload)


@router.post(
    "/{statement_id}/expenses/{expense_id}/confirm",
    response_model=CardStatementDetailResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="confirmCardStatementExpense",
)
async def confirm_card_statement_expense(
    statement_id: UUID,
    expense_id: UUID,
    payload: StatementExpenseConfirmRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> CardStatementDetailResponse:
    service = CardStatementService(db)
    return await service.confirm_statement_expense(
        statement_id, expense_id, current_user.id, payload
    )


@router.post(
    "/{statement_id}/mark-paid",
    response_model=CardStatementDetailResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="markCardStatementPaid",
)
async def mark_card_statement_paid(
    statement_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> CardStatementDetailResponse:
    service = CardStatementService(db)
    return await service.mark_paid(statement_id, current_user.id)


@router.post(
    "/{statement_id}/reopen",
    response_model=CardStatementDetailResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="reopenCardStatement",
)
async def reopen_card_statement(
    statement_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> CardStatementDetailResponse:
    service = CardStatementService(db)
    return await service.reopen_statement(statement_id, current_user.id)
