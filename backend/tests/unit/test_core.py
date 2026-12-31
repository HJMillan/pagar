import pytest
import sentry_sdk
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.errors import (
    AppError,
    ErrorCode,
    RequestIdMiddleware,
    SecurityHeadersMiddleware,
    build_error_payload,
    register_exception_handlers,
)
from app.core.observability import APP_VERSION, _scrub_event, capture_exception, init_sentry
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


def test_settings_production_rejects_default_or_short_secrets(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for var in (
        "JWT_SECRET",
        "CSRF_SECRET",
        "CRON_SECRET",
        "DATABASE_URL",
        "DATABASE_POOL_MODE",
        "FRONTEND_ORIGIN",
        "COOKIE_SECURE",
    ):
        monkeypatch.delenv(var, raising=False)
    prod_db = "postgresql+psycopg://app:StrongDbPass@db.example:5432/pagar?sslmode=require"
    with pytest.raises(ValueError, match="JWT_SECRET"):
        Settings(
            env="production",
            csrf_secret="c" * 32,
            cron_secret="r" * 32,
            database_url=prod_db,
            frontend_origin="https://pag.ar",
        )

    with pytest.raises(ValueError, match="CSRF_SECRET"):
        Settings(
            env="production",
            jwt_secret="j" * 32,
            csrf_secret="short",
            cron_secret="r" * 32,
            database_url=prod_db,
            frontend_origin="https://pag.ar",
        )

    with pytest.raises(ValueError, match="CRON_SECRET"):
        Settings(
            env="production",
            jwt_secret="j" * 32,
            csrf_secret="c" * 32,
            cron_secret="change-me-" + ("x" * 30),
            database_url=prod_db,
            frontend_origin="https://pag.ar",
        )

    with pytest.raises(ValueError, match="JWT_SECRET"):
        Settings(
            env="production",
            jwt_secret="replace-with-" + ("x" * 30),
            csrf_secret="c" * 32,
            cron_secret="r" * 32,
            database_url=prod_db,
            frontend_origin="https://pag.ar",
        )

    with pytest.raises(ValueError, match="distintos"):
        Settings(
            env="production",
            jwt_secret="s" * 32,
            csrf_secret="s" * 32,
            cron_secret="r" * 32,
            database_url=prod_db,
            frontend_origin="https://pag.ar",
        )

    with pytest.raises(ValueError, match="DATABASE_URL"):
        Settings(
            env="production",
            jwt_secret="j" * 32,
            csrf_secret="c" * 32,
            cron_secret="r" * 32,
            database_url="postgresql+psycopg://pagar:pagar@postgres:5432/pagar",
            frontend_origin="https://pag.ar",
        )

    with pytest.raises(ValueError, match="sslmode"):
        Settings(
            env="production",
            jwt_secret="j" * 32,
            csrf_secret="c" * 32,
            cron_secret="r" * 32,
            database_pool_mode="null_pool",
            database_url="postgresql+psycopg://app:StrongDbPass@ep-x.neon.tech/pagar",
            frontend_origin="https://pag.ar",
        )

    with pytest.raises(ValueError, match="HTTPS"):
        Settings(
            env="production",
            jwt_secret="j" * 32,
            csrf_secret="c" * 32,
            cron_secret="r" * 32,
            database_url=prod_db,
            frontend_origin="http://pag.ar",
        )


def test_settings_production_accepts_strong_secrets() -> None:
    settings = Settings(
        env="production",
        jwt_secret="j" * 32,
        csrf_secret="c" * 32,
        cron_secret="r" * 32,
        database_pool_mode="null_pool",
        database_url="postgresql+psycopg://app:StrongDbPass@ep-x.neon.tech/pagar?sslmode=require",
        frontend_origin="https://pag.ar",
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
        database_url="postgresql+psycopg://app:StrongDbPass@db.example:5432/pagar?sslmode=require",
        frontend_origin="https://pag.ar",
        sentry_dsn="https://public@example.ingest.sentry.io/1",
    )
    assert init_sentry(settings) is True
    assert captured_kwargs["dsn"] == "https://public@example.ingest.sentry.io/1"
    assert captured_kwargs["environment"] == "production"
    assert captured_kwargs["release"] == f"pagar-backend@{APP_VERSION}"
    assert captured_kwargs["send_default_pii"] is False
    assert captured_kwargs["include_local_variables"] is False
    assert captured_kwargs["before_send"] is _scrub_event

    scrubbed = _scrub_event(
        {
            "extra": {"password": "secret", "safe": "ok"},
            "request": {
                "headers": {"Authorization": "Bearer abc", "X-Request-ID": "req_1"},
                "cookies": "access_token=xyz",
            },
        },
        {},
    )
    assert scrubbed["extra"] == {"password": "[Filtered]", "safe": "ok"}
    assert scrubbed["request"]["headers"] == {
        "Authorization": "[Filtered]",
        "X-Request-ID": "req_1",
    }
    assert scrubbed["request"]["cookies"] == "[Filtered]"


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


def test_settings_cookie_secure_override() -> None:
    prod_db = "postgresql+psycopg://app:StrongDbPass@db.example:5432/pagar?sslmode=require"
    assert Settings(env="development").is_cookie_secure is False
    assert Settings(env="test").is_cookie_secure is False
    assert (
        Settings(
            env="production",
            jwt_secret="j" * 32,
            csrf_secret="c" * 32,
            cron_secret="r" * 32,
            database_url=prod_db,
            frontend_origin="https://pag.ar",
        ).is_cookie_secure
        is True
    )
    assert (
        Settings(
            env="production",
            cookie_secure=False,
            jwt_secret="j" * 32,
            csrf_secret="c" * 32,
            cron_secret="r" * 32,
            database_url=prod_db,
            frontend_origin="http://203.0.113.10",
        ).is_cookie_secure
        is False
    )


def test_security_headers_middleware_adds_api_headers() -> None:
    mini_app = FastAPI()
    mini_app.add_middleware(SecurityHeadersMiddleware)

    @mini_app.get("/api/v1/sample")
    async def sample() -> dict[str, str]:
        return {"ok": "true"}

    with TestClient(mini_app) as client:
        response = client.get("/api/v1/sample")

    assert response.status_code == 200
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert response.headers["permissions-policy"] == "camera=(), microphone=(), geolocation=()"
    assert response.headers["cache-control"] == "no-store"
    assert (
        response.headers["content-security-policy"]
        == "default-src 'none'; frame-ancestors 'none'"
    )


def test_request_id_sanitization_and_validation_error_strips_input() -> None:
    from pydantic import BaseModel, Field

    class SampleBody(BaseModel):
        password: str = Field(min_length=8)

    mini_app = FastAPI()
    mini_app.add_middleware(RequestIdMiddleware)
    register_exception_handlers(mini_app)

    @mini_app.post("/api/v1/echo")
    async def echo(body: SampleBody) -> dict[str, str]:
        return {"ok": str(len(body.password))}

    with TestClient(mini_app) as client:
        ok_rid = client.post(
            "/api/v1/echo",
            headers={"X-Request-ID": "trace_abc-123.ok"},
            json={"password": "ValidPassword123"},
        )
        assert ok_rid.headers["x-request-id"] == "trace_abc-123.ok"

        bad_rid = client.post(
            "/api/v1/echo",
            headers={"X-Request-ID": "invalid id with spaces and $chars"},
            json={"password": "short"},
        )
        assert bad_rid.status_code == 422
        assert bad_rid.headers["x-request-id"].startswith("req_")
        errors = bad_rid.json()["error"]["details"]["errors"]
        assert errors
        assert all("input" not in err for err in errors)
