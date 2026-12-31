import asyncio
import json
import sys

from app.core.clock import utc_now
from app.core.config import get_settings
from app.core.database import async_session_factory
from app.core.observability import capture_exception, flush_sentry, init_sentry
from app.repositories.auth_repository import AuthRepository


async def main() -> None:
    async with async_session_factory() as db:
        result = await AuthRepository(db).cleanup_expired_auth_records(now=utc_now())
        print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    init_sentry(get_settings())
    try:
        asyncio.run(main())
    except Exception as exc:  # noqa: BLE001
        capture_exception(exc, tags={"job": "cleanup_auth_cli"})
        flush_sentry()
        print(f"cleanup_auth failed: {exc}", file=sys.stderr)
        sys.exit(1)
