from typing import Any

import sentry_sdk

from app.core.config import Settings

APP_VERSION = "1.0.0"


_SENSITIVE_KEY_MARKERS = (
    "password",
    "token",
    "secret",
    "authorization",
    "cookie",
    "dsn",
    "database_url",
)


def _is_sensitive_key(key: str) -> bool:
    lowered = key.lower()
    return any(marker in lowered for marker in _SENSITIVE_KEY_MARKERS)


def _scrub_event(event: dict[str, Any], _hint: dict[str, Any]) -> dict[str, Any]:
    extra = event.get("extra")
    if isinstance(extra, dict):
        event["extra"] = {
            key: ("[Filtered]" if _is_sensitive_key(str(key)) else val)
            for key, val in extra.items()
        }
    req = event.get("request")
    if isinstance(req, dict):
        headers = req.get("headers")
        if isinstance(headers, dict):
            req["headers"] = {
                key: ("[Filtered]" if _is_sensitive_key(str(key)) else val)
                for key, val in headers.items()
            }
        data = req.get("data")
        if isinstance(data, dict):
            req["data"] = {
                key: ("[Filtered]" if _is_sensitive_key(str(key)) else val)
                for key, val in data.items()
            }
        if "cookies" in req:
            req["cookies"] = "[Filtered]"
    return event


def init_sentry(settings: Settings) -> bool:
    dsn = settings.sentry_dsn.strip()
    if not dsn:
        return False

    sentry_sdk.init(
        dsn=dsn,
        environment=settings.env,
        release=f"pagar-backend@{APP_VERSION}",
        send_default_pii=False,
        include_local_variables=False,
        traces_sample_rate=0.0,
        before_send=_scrub_event,  # type: ignore[arg-type]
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
