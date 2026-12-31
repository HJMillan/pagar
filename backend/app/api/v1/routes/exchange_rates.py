from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, require_admin, verify_csrf
from app.models.user import User
from app.schemas.exchange_rate import (
    ExchangeRateResponse,
    LatestExchangeRateResponse,
    ManualExchangeRateCreateRequest,
    PaginatedExchangeRatesResponse,
    QuoteKind,
    RateSide,
)
from app.services.exchange_rate_service import ExchangeRateService

router = APIRouter(prefix="/exchange-rates", tags=["exchange-rates"])


@router.get(
    "/latest",
    response_model=LatestExchangeRateResponse,
    operation_id="getLatestExchangeRate",
)
async def get_latest_exchange_rate(
    quote_kind: Annotated[QuoteKind | None, Query()] = None,
    rate_side: Annotated[RateSide | None, Query()] = None,
    target_date: Annotated[date | None, Query(alias="date")] = None,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> LatestExchangeRateResponse:
    service = ExchangeRateService(db)
    return await service.get_latest_for_user(
        user_id=current_user.id,
        quote_kind=quote_kind,
        rate_side=rate_side,
        target_date=target_date,
    )


@router.get(
    "",
    response_model=PaginatedExchangeRatesResponse,
    operation_id="listExchangeRates",
)
async def list_exchange_rates(
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    date_from: Annotated[date | None, Query()] = None,
    date_to: Annotated[date | None, Query()] = None,
    quote_kind: Annotated[QuoteKind | None, Query()] = None,
    source: Annotated[str | None, Query(max_length=40)] = None,
    _current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> PaginatedExchangeRatesResponse:
    service = ExchangeRateService(db)
    return await service.list_rates(
        page=page,
        page_size=page_size,
        date_from=date_from,
        date_to=date_to,
        quote_kind=quote_kind,
        source=source,
    )


@router.post(
    "",
    response_model=ExchangeRateResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="createManualExchangeRate",
)
async def create_manual_exchange_rate(
    payload: ManualExchangeRateCreateRequest,
    _admin_user: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ExchangeRateResponse:
    service = ExchangeRateService(db)
    return await service.create_or_update_manual_rate(payload)
