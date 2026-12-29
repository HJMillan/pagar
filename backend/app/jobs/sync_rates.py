import asyncio
import json
import sys

from app.core.database import async_session_factory
from app.services.exchange_rate_service import ExchangeRateService


async def main() -> None:
    async with async_session_factory() as db:
        service = ExchangeRateService(db)
        result = await service.sync_rates()
        print(json.dumps(result.model_dump(mode="json"), ensure_ascii=False))


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as exc:  # noqa: BLE001
        print(f"sync_rates failed: {exc}", file=sys.stderr)
        sys.exit(1)
