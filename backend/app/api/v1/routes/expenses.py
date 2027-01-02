from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import enforce_rate_limit, get_current_user, verify_csrf
from app.core.errors import AppError, ErrorCode
from app.models.user import User
from app.schemas.analytics import ViewMode
from app.schemas.csv_import import CsvImportResponse
from app.schemas.expense import (
    Currency,
    EntryType,
    ExpenseCreateRequest,
    ExpenseOrigin,
    ExpensePreviewRequest,
    ExpensePreviewResponse,
    ExpenseResponse,
    ExpenseStatus,
    ExpenseSuggestionResponse,
    ExpenseUpdateRequest,
    PaginatedExpensesResponse,
    PaymentMethod,
    UsdSettlement,
)
from app.services.csv_import_service import CsvImportService, build_template_csv
from app.services.expense_service import ExpenseService

router = APIRouter(prefix="/expenses", tags=["expenses"])

_csv_import_rate_limit = enforce_rate_limit(
    scope="csv_import",
    max_requests_getter=lambda s: s.rate_limit_csv_max,
    window_seconds_getter=lambda s: s.rate_limit_window_seconds,
    by_user=True,
)
_preview_rate_limit = enforce_rate_limit(
    scope="expense_preview",
    max_requests_getter=lambda s: s.rate_limit_preview_max,
    window_seconds_getter=lambda s: s.rate_limit_preview_window_seconds,
    by_user=True,
)


@router.get("", response_model=PaginatedExpensesResponse, operation_id="listExpenses")
async def list_expenses(
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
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
    entry_type: Annotated[EntryType | None, Query()] = None,
    view_mode: Annotated[ViewMode, Query()] = "accrual",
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
        entry_type=entry_type,
        view_mode=view_mode,
        search=search,
    )


@router.get(
    "/suggestion",
    response_model=ExpenseSuggestionResponse | None,
    operation_id="suggestExpenseFields",
)
async def suggest_expense_fields(
    concept: Annotated[str, Query(min_length=1, max_length=160)],
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ExpenseSuggestionResponse | None:
    return await ExpenseService(db).suggest_from_concept(current_user.id, concept)


@router.get("/import/template", operation_id="downloadExpensesCsvTemplate")
async def download_expenses_csv_template(
    _current_user: User = Depends(get_current_user),  # noqa: B008
) -> Response:
    # The mark tells a spreadsheet that the accents are UTF-8
    content = build_template_csv().encode("utf-8-sig")
    return Response(
        content=content,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="pagar-plantilla-gastos.csv"'
        },
    )


@router.post(
    "/import/csv",
    response_model=CsvImportResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf), Depends(_csv_import_rate_limit)],
    operation_id="importExpensesCsv",
)
async def import_expenses_csv(
    file: Annotated[UploadFile, File(...)],
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> CsvImportResponse:
    settings = get_settings()
    raw_bytes = await file.read(settings.csv_max_file_bytes + 1)
    if len(raw_bytes) > settings.csv_max_file_bytes:
        raise AppError(
            code=ErrorCode.CSV_INVALID_FORMAT,
            message=(
                "El archivo supera el tamaño máximo permitido "
                f"({settings.csv_max_file_bytes} bytes)."
            ),
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    service = CsvImportService(db, settings)
    return await service.import_csv(current_user.id, raw_bytes)


@router.post(
    "/preview",
    response_model=ExpensePreviewResponse,
    dependencies=[Depends(verify_csrf), Depends(_preview_rate_limit)],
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
    "/{expense_id}/restore",
    response_model=ExpenseResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="restoreExpense",
)
async def restore_expense(
    expense_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ExpenseResponse:
    service = ExpenseService(db)
    return await service.restore_expense(expense_id, current_user.id)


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
