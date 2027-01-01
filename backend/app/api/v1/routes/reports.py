from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import enforce_rate_limit, get_current_user
from app.models.user import User
from app.schemas.analytics import ViewMode
from app.schemas.expense import (
    Currency,
    EntryType,
    ExpenseOrigin,
    ExpenseStatus,
    PaymentMethod,
    UsdSettlement,
)
from app.services.report_service import ReportService

router = APIRouter(prefix="/reports", tags=["reports"])

_reports_rate_limit = enforce_rate_limit(
    scope="reports_export",
    max_requests_getter=lambda s: s.rate_limit_reports_max,
    window_seconds_getter=lambda s: s.rate_limit_window_seconds,
    by_user=True,
)


def _attachment_headers(filename: str) -> dict[str, str]:
    return {
        "Content-Disposition": f'attachment; filename="{filename}"',
        "Cache-Control": "no-store",
    }


@router.get(
    "/expenses.csv",
    response_class=Response,
    dependencies=[Depends(_reports_rate_limit)],
    responses={200: {"content": {"text/csv": {"schema": {"type": "string", "format": "binary"}}}}},
    operation_id="exportExpensesCsv",
)
async def export_expenses_csv(
    date_from: Annotated[date | None, Query()] = None,
    date_to: Annotated[date | None, Query()] = None,
    category_id: Annotated[UUID | None, Query()] = None,
    tag_id: Annotated[UUID | None, Query()] = None,
    currency: Annotated[Currency | None, Query()] = None,
    payment_method: Annotated[PaymentMethod | None, Query()] = None,
    expense_origin: Annotated[ExpenseOrigin | None, Query()] = None,
    usd_settlement: Annotated[UsdSettlement | None, Query()] = None,
    status_filter: Annotated[ExpenseStatus | None, Query(alias="status")] = None,
    card_id: Annotated[UUID | None, Query()] = None,
    entry_type: Annotated[EntryType | None, Query()] = None,
    search: Annotated[str | None, Query(max_length=160)] = None,
    view_mode: Annotated[ViewMode | None, Query()] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    service = ReportService(db)
    content, filename = await service.export_expenses_csv(
        user_id=current_user.id,
        view_mode=view_mode,
        date_from=date_from,
        date_to=date_to,
        category_id=category_id,
        tag_id=tag_id,
        currency=currency,
        payment_method=payment_method,
        expense_origin=expense_origin,
        usd_settlement=usd_settlement,
        status=status_filter,
        card_id=card_id,
        entry_type=entry_type,
        search=search,
    )
    return Response(
        content=content,
        media_type="text/csv; charset=utf-8",
        headers=_attachment_headers(filename),
    )


@router.get(
    "/monthly.xlsx",
    response_class=Response,
    dependencies=[Depends(_reports_rate_limit)],
    responses={
        200: {
            "content": {
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
                    "schema": {"type": "string", "format": "binary"}
                }
            }
        }
    },
    operation_id="exportMonthlyExcel",
)
async def export_monthly_excel(
    year: Annotated[int | None, Query(ge=2000, le=2100)] = None,
    month: Annotated[int | None, Query(ge=1, le=12)] = None,
    view_mode: Annotated[ViewMode | None, Query()] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    service = ReportService(db)
    content, filename = await service.export_monthly_excel(
        user_id=current_user.id,
        year=year,
        month=month,
        view_mode=view_mode,
    )
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers=_attachment_headers(filename),
    )


@router.get(
    "/monthly.pdf",
    response_class=Response,
    dependencies=[Depends(_reports_rate_limit)],
    responses={
        200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}}
    },
    operation_id="exportMonthlyPdf",
)
async def export_monthly_pdf(
    year: Annotated[int | None, Query(ge=2000, le=2100)] = None,
    month: Annotated[int | None, Query(ge=1, le=12)] = None,
    view_mode: Annotated[ViewMode | None, Query()] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    service = ReportService(db)
    content, filename = await service.export_monthly_pdf(
        user_id=current_user.id,
        year=year,
        month=month,
        view_mode=view_mode,
    )
    return Response(
        content=content,
        media_type="application/pdf",
        headers=_attachment_headers(filename),
    )
