import asyncio
import json
import sys

from app.core.config import get_settings
from app.core.database import async_session_factory
from app.core.observability import capture_exception, flush_sentry, init_sentry
from app.services.exchange_rate_service import ExchangeRateService


async def main() -> None:
    async with async_session_factory() as db:
        service = ExchangeRateService(db)
        result = await service.sync_rates()
        print(json.dumps(result.model_dump(mode="json"), ensure_ascii=False))


if __name__ == "__main__":
    init_sentry(get_settings())
    try:
        asyncio.run(main())
    except Exception as exc:  # noqa: BLE001
        capture_exception(exc, tags={"job": "sync_rates_cli"})
        flush_sentry()
        print(f"sync_rates failed: {exc}", file=sys.stderr)
        sys.exit(1)
