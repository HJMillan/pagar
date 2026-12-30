import secrets

from fastapi import APIRouter, Depends, Header, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.errors import AppError, ErrorCode
from app.schemas.exchange_rate import SyncRatesResponse
from app.schemas.recurring import ProcessRecurringResponse
from app.services.exchange_rate_service import ExchangeRateService
from app.services.recurring_service import RecurringService

router = APIRouter(prefix="/internal", tags=["internal"])


def _verify_cron_secret(x_cron_secret: str | None = Header(default=None)) -> None:
    settings = get_settings()
    if not x_cron_secret or not secrets.compare_digest(x_cron_secret, settings.cron_secret):
        raise AppError(
            code=ErrorCode.AUTH_INVALID_CRON_SECRET,
            message="Credencial de cron inválida o ausente.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )


@router.post(
    "/sync-rates",
    response_model=SyncRatesResponse,
    dependencies=[Depends(_verify_cron_secret)],
    operation_id="syncExchangeRates",
)
async def sync_exchange_rates(
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> SyncRatesResponse:
    service = ExchangeRateService(db)
    return await service.sync_rates()


@router.post(
    "/process-recurring",
    response_model=ProcessRecurringResponse,
    dependencies=[Depends(_verify_cron_secret)],
    operation_id="processRecurringExpenses",
)
async def process_recurring_expenses(
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ProcessRecurringResponse:
    service = RecurringService(db)
    return await service.process_due_auto_recurring()
