from collections.abc import Callable
from datetime import UTC, datetime


def _default_utc_now() -> datetime:
    return datetime.now(UTC)


_clock_state: dict[str, Callable[[], datetime]] = {"provider": _default_utc_now}


def utc_now() -> datetime:
    """Return current UTC datetime via injectable clock for deterministic tests."""
    current = _clock_state["provider"]()
    if current.tzinfo is None:
        return current.replace(tzinfo=UTC)
    return current.astimezone(UTC)


def set_clock_provider(provider: Callable[[], datetime]) -> None:
    _clock_state["provider"] = provider


def reset_clock_provider() -> None:
    _clock_state["provider"] = _default_utc_now
