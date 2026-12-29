from typing import Any

import sentry_sdk

from app.core.config import Settings

APP_VERSION = "1.0.0"


def init_sentry(settings: Settings) -> bool:
    dsn = settings.sentry_dsn.strip()
    if not dsn:
        return False

    sentry_sdk.init(
        dsn=dsn,
        environment=settings.env,
        release=f"pagar-backend@{APP_VERSION}",
        send_default_pii=False,
        traces_sample_rate=0.0,
    )
    return True


def capture_exception(
    exc: BaseException,
    *,
    tags: dict[str, str] | None = None,
    extra: dict[str, Any] | None = None,
) -> None:
    if not sentry_sdk.is_initialized():
        return

    with sentry_sdk.new_scope() as scope:
        if tags:
            for key, value in tags.items():
                scope.set_tag(key, value)
        if extra:
            for key, value in extra.items():
                scope.set_extra(key, value)
        sentry_sdk.capture_exception(exc)


def flush_sentry(timeout: float = 2.0) -> None:
    if sentry_sdk.is_initialized():
        sentry_sdk.flush(timeout=timeout)
