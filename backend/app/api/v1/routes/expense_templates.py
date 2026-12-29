from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, verify_csrf
from app.models.user import User
from app.schemas.expense_template import (
    ExpenseTemplateCreateRequest,
    ExpenseTemplateResponse,
    ExpenseTemplateUpdateRequest,
)
from app.services.expense_template_service import ExpenseTemplateService

router = APIRouter(prefix="/expense-templates", tags=["expense-templates"])


@router.get(
    "",
    response_model=list[ExpenseTemplateResponse],
    operation_id="listExpenseTemplates",
)
async def list_expense_templates(
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[ExpenseTemplateResponse]:
    service = ExpenseTemplateService(db)
    return await service.list_templates(current_user.id)


@router.post(
    "",
    response_model=ExpenseTemplateResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="createExpenseTemplate",
)
async def create_expense_template(
    payload: ExpenseTemplateCreateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ExpenseTemplateResponse:
    service = ExpenseTemplateService(db)
    return await service.create_template(current_user.id, payload)


@router.put(
    "/{template_id}",
    response_model=ExpenseTemplateResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="updateExpenseTemplate",
)
async def update_expense_template(
    template_id: UUID,
    payload: ExpenseTemplateUpdateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ExpenseTemplateResponse:
    service = ExpenseTemplateService(db)
    return await service.update_template(template_id, current_user.id, payload)


@router.delete(
    "/{template_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
    operation_id="deleteExpenseTemplate",
)
async def delete_expense_template(
    template_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    service = ExpenseTemplateService(db)
    await service.delete_template(template_id, current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
