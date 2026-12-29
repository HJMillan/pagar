import pytest
import sentry_sdk

from app.core.config import Settings
from app.core.errors import AppError, ErrorCode, build_error_payload
from app.core.observability import APP_VERSION, capture_exception, init_sentry
from app.services.exchange_rate_service import ExchangeRateService


def test_settings_normalizes_postgres_scheme() -> None:
    settings_old = Settings(database_url="postgres://user:pass@host:5432/db")
    settings_std = Settings(database_url="postgresql://user:pass@host:5432/db")
    settings_ok = Settings(database_url="postgresql+psycopg://user:pass@host:5432/db")

    assert settings_old.database_url == "postgresql+psycopg://user:pass@host:5432/db"
    assert settings_std.database_url == "postgresql+psycopg://user:pass@host:5432/db"
    assert settings_ok.database_url == "postgresql+psycopg://user:pass@host:5432/db"


def test_settings_accepts_null_pool_and_queue_pool() -> None:
    assert Settings(database_pool_mode="null_pool").database_pool_mode == "null_pool"
    assert Settings(database_pool_mode="queue_pool").database_pool_mode == "queue_pool"


def test_settings_production_rejects_default_or_short_secrets() -> None:
    with pytest.raises(ValueError, match="JWT_SECRET"):
        Settings(
            env="production",
            csrf_secret="c" * 32,
            cron_secret="r" * 32,
        )

    with pytest.raises(ValueError, match="CSRF_SECRET"):
        Settings(
            env="production",
            jwt_secret="j" * 32,
            csrf_secret="short",
            cron_secret="r" * 32,
        )

    with pytest.raises(ValueError, match="CRON_SECRET"):
        Settings(
            env="production",
            jwt_secret="j" * 32,
            csrf_secret="c" * 32,
            cron_secret="change-me-" + ("x" * 30),
        )


def test_settings_production_accepts_strong_secrets() -> None:
    settings = Settings(
        env="production",
        jwt_secret="j" * 32,
        csrf_secret="c" * 32,
        cron_secret="r" * 32,
    )
    assert settings.env == "production"


def test_init_sentry_noop_when_dsn_empty(monkeypatch: pytest.MonkeyPatch) -> None:
    called = False

    def fake_init(**_kwargs: object) -> None:
        nonlocal called
        called = True

    monkeypatch.setattr(sentry_sdk, "init", fake_init)
    assert init_sentry(Settings(sentry_dsn="   ")) is False
    assert called is False


def test_init_sentry_configures_sdk_when_dsn_present(monkeypatch: pytest.MonkeyPatch) -> None:
    captured_kwargs: dict[str, object] = {}

    def fake_init(**kwargs: object) -> None:
        captured_kwargs.update(kwargs)

    monkeypatch.setattr(sentry_sdk, "init", fake_init)
    settings = Settings(
        env="production",
        jwt_secret="j" * 32,
        csrf_secret="c" * 32,
        cron_secret="r" * 32,
        sentry_dsn="https://public@example.ingest.sentry.io/1",
    )
    assert init_sentry(settings) is True
    assert captured_kwargs["dsn"] == "https://public@example.ingest.sentry.io/1"
    assert captured_kwargs["environment"] == "production"
    assert captured_kwargs["release"] == f"pagar-backend@{APP_VERSION}"
    assert captured_kwargs["send_default_pii"] is False


def test_capture_exception_noop_when_uninitialized(monkeypatch: pytest.MonkeyPatch) -> None:
    captured = False

    def fake_capture(_exc: BaseException) -> None:
        nonlocal captured
        captured = True

    monkeypatch.setattr(sentry_sdk, "is_initialized", lambda: False)
    monkeypatch.setattr(sentry_sdk, "capture_exception", fake_capture)
    capture_exception(RuntimeError("boom"), tags={"job": "test"})
    assert captured is False


def test_capture_exception_sets_tags_and_extra_when_initialized(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FakeScope:
        def __init__(self) -> None:
            self.tags: dict[str, str] = {}
            self.extra: dict[str, object] = {}

        def set_tag(self, key: str, value: str) -> None:
            self.tags[key] = value

        def set_extra(self, key: str, value: object) -> None:
            self.extra[key] = value

        def __enter__(self) -> "FakeScope":
            return self

        def __exit__(self, *_args: object) -> None:
            return None

    fake_scope = FakeScope()
    captured_exc: list[BaseException] = []

    monkeypatch.setattr(sentry_sdk, "is_initialized", lambda: True)
    monkeypatch.setattr(sentry_sdk, "new_scope", lambda: fake_scope)
    monkeypatch.setattr(sentry_sdk, "capture_exception", captured_exc.append)

    err = RuntimeError("boom")
    capture_exception(err, tags={"job": "sync_rates"}, extra={"attempt": 2})

    assert captured_exc == [err]
    assert fake_scope.tags == {"job": "sync_rates"}
    assert fake_scope.extra == {"attempt": 2}


async def test_sync_rates_reports_provider_failure_to_observability(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    reported: list[tuple[BaseException, dict[str, str] | None]] = []

    def fake_capture(
        exc: BaseException,
        *,
        tags: dict[str, str] | None = None,
        extra: dict[str, object] | None = None,
    ) -> None:
        del extra
        reported.append((exc, tags))

    class FailingProvider:
        async def fetch_rates(self) -> list[object]:
            raise AppError(
                code=ErrorCode.RATE_SYNC_FAILED,
                message="No se pudo sincronizar.",
                status_code=502,
            )

    monkeypatch.setattr(
        "app.services.exchange_rate_service.capture_exception",
        fake_capture,
    )

    service = ExchangeRateService(db=None, provider=FailingProvider())  # type: ignore[arg-type]
    with pytest.raises(AppError) as exc_info:
        await service.sync_rates()

    assert exc_info.value.code == ErrorCode.RATE_SYNC_FAILED
    assert len(reported) == 1
    assert reported[0][1] == {"job": "sync_rates", "error_code": "RATE_SYNC_FAILED"}


def test_error_payload_matches_standard_envelope() -> None:
    payload = build_error_payload(
        code=ErrorCode.COMMON_NOT_FOUND,
        message="Recurso no encontrado.",
        details={"id": "abc"},
        request_id="req_test_123",
    )

    assert payload == {
        "error": {
            "code": "COMMON_NOT_FOUND",
            "message": "Recurso no encontrado.",
            "details": {"id": "abc"},
            "request_id": "req_test_123",
        }
    }
