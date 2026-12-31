from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    env: Literal["development", "test", "production"] = "development"
    app_domain: str = "pag.ar"
    timezone: str = "America/Argentina/Buenos_Aires"

    database_url: str = "postgresql+psycopg://pagar:pagar@postgres:5432/pagar"
    database_pool_mode: Literal["queue_pool", "null_pool"] = "queue_pool"

    jwt_secret: str = "dev-only-jwt-secret-change-me-minimum-32-bytes"  # noqa: S105
    csrf_secret: str = "dev-only-csrf-secret-change-me-minimum-32-bytes"  # noqa: S105
    cron_secret: str = "dev-only-cron-secret-change-me-minimum-32-bytes"  # noqa: S105

    allow_public_registration: bool = False
    frontend_origin: str = "http://localhost:5173"
    trusted_proxy_hops: int = Field(default=1, ge=0, le=10)

    access_token_expire_minutes: int = Field(default=15, ge=1)
    refresh_token_expire_days: int = Field(default=30, ge=1)
    login_max_attempts: int = Field(default=5, ge=1)
    login_lock_minutes: int = Field(default=15, ge=1)

    rate_limit_register_max: int = Field(default=15, ge=1)
    rate_limit_register_window_seconds: int = Field(default=900, ge=1)
    rate_limit_csv_max: int = Field(default=20, ge=1)
    rate_limit_reports_max: int = Field(default=30, ge=1)
    rate_limit_preview_max: int = Field(default=120, ge=1)
    rate_limit_window_seconds: int = Field(default=900, ge=1)
    rate_limit_preview_window_seconds: int = Field(default=60, ge=1)

    csv_max_rows: int = Field(default=1000, ge=1)
    csv_max_file_bytes: int = Field(default=2097152, ge=1024)

    sentry_dsn: str = ""

    @field_validator("database_url", mode="before")
    @classmethod
    def normalize_database_url(cls, value: str) -> str:
        if isinstance(value, str):
            if value.startswith("postgres://"):
                return value.replace("postgres://", "postgresql+psycopg://", 1)
            if value.startswith("postgresql://"):
                return value.replace("postgresql://", "postgresql+psycopg://", 1)
        return value

    @model_validator(mode="after")
    def validate_production_secrets(self) -> "Settings":
        if self.env != "production":
            return self

        for field_name in ("jwt_secret", "csrf_secret", "cron_secret"):
            value = getattr(self, field_name).strip()
            if (
                len(value) < 32
                or value.startswith("dev-only-")
                or value.startswith("change-me")
            ):
                raise ValueError(
                    f"{field_name.upper()} debe tener al menos 32 caracteres "
                    "y no usar valores por defecto en producción."
                )
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
