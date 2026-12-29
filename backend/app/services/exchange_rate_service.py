from datetime import date
from math import ceil
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.errors import AppError, ErrorCode
from app.core.money import RATE_QUANT, format_decimal_str, round_rate, today_ar
from app.core.observability import capture_exception
from app.integrations.exchange_rate_provider import (
    ProveedorCotizacion,
    build_default_exchange_rate_provider,
)
from app.models.exchange_rate import ExchangeRate
from app.repositories.exchange_rate_repository import ExchangeRateRepository
from app.repositories.user_repository import UserRepository
from app.schemas.exchange_rate import (
    ExchangeRateResponse,
    LatestExchangeRateResponse,
    ManualExchangeRateCreateRequest,
    PaginatedExchangeRatesResponse,
    QuoteKind,
    RateSide,
    SyncRatesResponse,
)


def _to_rate_response(rate: ExchangeRate) -> ExchangeRateResponse:
    return ExchangeRateResponse(
        id=rate.id,
        source=rate.source,
        quote_kind=rate.quote_kind,  # type: ignore[arg-type]
        buy=format_decimal_str(rate.buy, RATE_QUANT),
        sell=format_decimal_str(rate.sell, RATE_QUANT),
        rate_date=rate.rate_date,
        fetched_at=rate.fetched_at,
    )


class ExchangeRateService:
    def __init__(
        self,
        db: AsyncSession,
        provider: ProveedorCotizacion | None = None,
    ) -> None:
        self._db = db
        self._rates = ExchangeRateRepository(db)
        self._users = UserRepository(db)
        self._provider = provider

    async def get_latest_for_user(
        self,
        *,
        user_id: UUID,
        quote_kind: QuoteKind | None = None,
        rate_side: RateSide | None = None,
        target_date: date | None = None,
    ) -> LatestExchangeRateResponse:
        settings = await self._users.get_settings_by_user_id(user_id)
        effective_kind: QuoteKind = quote_kind or (
            settings.default_quote_kind if settings else "billete"  # type: ignore[assignment]
        )
        effective_side: RateSide = rate_side or (
            settings.default_rate_side if settings else "sell"  # type: ignore[assignment]
        )
        requested_date = target_date or today_ar()

        rate = await self._rates.get_latest_on_or_before(
            quote_kind=effective_kind,
            target_date=requested_date,
        )
        if rate is None:
            raise AppError(
                code=ErrorCode.RATE_NOT_AVAILABLE,
                message=(
                    f"No hay cotización disponible para {effective_kind} "
                    f"hasta la fecha {requested_date.isoformat()}."
                ),
                status_code=status.HTTP_404_NOT_FOUND,
                details={
                    "quote_kind": effective_kind,
                    "requested_date": requested_date.isoformat(),
                },
            )

        selected = rate.buy if effective_side == "buy" else rate.sell
        return LatestExchangeRateResponse(
            id=rate.id,
            source=rate.source,
            quote_kind=rate.quote_kind,  # type: ignore[arg-type]
            rate_side=effective_side,
            buy=format_decimal_str(rate.buy, RATE_QUANT),
            sell=format_decimal_str(rate.sell, RATE_QUANT),
            selected_rate=format_decimal_str(selected, RATE_QUANT),
            requested_date=requested_date,
            rate_date=rate.rate_date,
            is_fallback_date=rate.rate_date < requested_date,
            fetched_at=rate.fetched_at,
        )

    async def list_rates(
        self,
        *,
        page: int,
        page_size: int,
        date_from: date | None = None,
        date_to: date | None = None,
        quote_kind: QuoteKind | None = None,
        source: str | None = None,
    ) -> PaginatedExchangeRatesResponse:
        items, total = await self._rates.list_paginated(
            page=page,
            page_size=page_size,
            date_from=date_from,
            date_to=date_to,
            quote_kind=quote_kind,
            source=source,
        )
        total_pages = ceil(total / page_size) if total > 0 else 0
        return PaginatedExchangeRatesResponse(
            items=[_to_rate_response(item) for item in items],
            page=page,
            page_size=page_size,
            total=total,
            total_pages=total_pages,
        )

    async def create_or_update_manual_rate(
        self, payload: ManualExchangeRateCreateRequest
    ) -> ExchangeRateResponse:
        stored = await self._rates.upsert_rate(
            source="manual_admin",
            quote_kind=payload.quote_kind,
            buy=round_rate(payload.buy),
            sell=round_rate(payload.sell),
            rate_date=payload.rate_date,
            fetched_at=utc_now(),
        )
        await self._db.commit()
        return _to_rate_response(stored)

    async def sync_rates(self) -> SyncRatesResponse:
        provider = self._provider or build_default_exchange_rate_provider()
        try:
            fetched_items = await provider.fetch_rates()
        except Exception as exc:
            capture_exception(
                exc,
                tags={
                    "job": "sync_rates",
                    "error_code": str(getattr(exc, "code", "UNEXPECTED")),
                },
            )
            raise
        now = utc_now()
        stored_items: list[ExchangeRate] = []
        for item in fetched_items:
            stored = await self._rates.upsert_rate(
                source=item.source,
                quote_kind=item.quote_kind,
                buy=round_rate(item.buy),
                sell=round_rate(item.sell),
                rate_date=item.rate_date,
                fetched_at=now,
            )
            stored_items.append(stored)
        await self._db.commit()
        return SyncRatesResponse(
            synced_count=len(stored_items),
            rates=[_to_rate_response(item) for item in stored_items],
        )
