from collections.abc import Callable
from datetime import UTC, datetime


def _default_utc_now() -> datetime:
    return datetime.now(UTC)


_now_provider: Callable[[], datetime] = _default_utc_now


def utc_now() -> datetime:
    """Return current UTC datetime via injectable clock for deterministic tests."""
    current = _now_provider()
    if current.tzinfo is None:
        return current.replace(tzinfo=UTC)
    return current.astimezone(UTC)


def set_clock_provider(provider: Callable[[], datetime]) -> None:
    global _now_provider
    _now_provider = provider


def reset_clock_provider() -> None:
    global _now_provider
    _now_provider = _default_utc_now
