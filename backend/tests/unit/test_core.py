from app.core.config import Settings
from app.core.errors import ErrorCode, build_error_payload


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
