from functools import lru_cache
from typing import Literal
from urllib.parse import parse_qs, urlsplit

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
    cookie_secure: bool | None = None

    access_token_expire_minutes: int = Field(default=15, ge=1)
    refresh_token_expire_days: int = Field(default=30, ge=1)
    login_max_attempts: int = Field(default=5, ge=1)
    login_lock_minutes: int = Field(default=15, ge=1)
    login_account_delay_seconds: int = Field(default=30, ge=1)
    known_device_expire_days: int = Field(default=180, ge=1)

    rate_limit_login_ip_max: int = Field(default=30, ge=1)
    rate_limit_login_ip_window_seconds: int = Field(default=900, ge=1)
    rate_limit_register_max: int = Field(default=15, ge=1)
    rate_limit_register_window_seconds: int = Field(default=900, ge=1)
    rate_limit_csv_max: int = Field(default=20, ge=1)
    rate_limit_reports_max: int = Field(default=30, ge=1)
    rate_limit_preview_max: int = Field(default=120, ge=1)
    rate_limit_health_db_max: int = Field(default=60, ge=1)
    rate_limit_health_db_window_seconds: int = Field(default=60, ge=1)
    rate_limit_window_seconds: int = Field(default=900, ge=1)
    rate_limit_preview_window_seconds: int = Field(default=60, ge=1)

    csv_max_rows: int = Field(default=1000, ge=1)
    csv_max_file_bytes: int = Field(default=2097152, ge=1024)

    sentry_dsn: str = ""

    # Email: off until SMTP_HOST and EMAIL_FROM are set
    smtp_host: str = ""
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_security: Literal["starttls", "ssl", "none"] = "starttls"
    email_from: str = ""
    password_reset_expire_minutes: int = Field(default=60, ge=1)
    email_verification_expire_hours: int = Field(default=48, ge=1)
    rate_limit_account_email_max: int = Field(default=3, ge=1)
    rate_limit_account_email_window_seconds: int = Field(default=3600, ge=1)
    rate_limit_account_max: int = Field(default=10, ge=1)

    @field_validator("database_url", mode="before")
    @classmethod
    def normalize_database_url(cls, value: str) -> str:
        if isinstance(value, str):
            if value.startswith("postgres://"):
                return value.replace("postgres://", "postgresql+psycopg://", 1)
            if value.startswith("postgresql://"):
                return value.replace("postgresql://", "postgresql+psycopg://", 1)
        return value

    @property
    def email_enabled(self) -> bool:
        return bool(self.smtp_host.strip() and self.email_from.strip())

    @property
    def is_cookie_secure(self) -> bool:
        if self.cookie_secure is not None:
            return self.cookie_secure
        return self.env == "production"

    @model_validator(mode="after")
    def validate_production_secrets(self) -> "Settings":
        if self.env != "production":
            return self

        secret_values: list[str] = []
        for field_name in ("jwt_secret", "csrf_secret", "cron_secret"):
            value = getattr(self, field_name).strip()
            if (
                len(value) < 32
                or value.startswith("dev-only-")
                or value.startswith("change-me")
                or value.startswith("replace-with-")
            ):
                raise ValueError(
                    f"{field_name.upper()} debe tener al menos 32 caracteres "
                    "y no usar valores por defecto en producción."
                )
            secret_values.append(value)

        if len(set(secret_values)) != 3:
            raise ValueError(
                "JWT_SECRET, CSRF_SECRET y CRON_SECRET deben ser distintos entre sí en producción."
            )

        db_url = self.database_url.strip()
        if "pagar:pagar@postgres" in db_url or "replace-with-" in db_url:
            raise ValueError(
                "DATABASE_URL no puede usar credenciales por defecto o placeholders en producción."
            )

        if self.database_pool_mode == "null_pool":
            query_params = parse_qs(urlsplit(db_url).query)
            ssl_modes = {mode.lower() for mode in query_params.get("sslmode", [])}
            if not (ssl_modes & {"require", "verify-ca", "verify-full"}):
                raise ValueError(
                    "DATABASE_URL debe incluir sslmode=require, verify-ca o verify-full "
                    "cuando DATABASE_POOL_MODE=null_pool en producción."
                )

        if self.email_enabled and self.smtp_security == "none":
            raise ValueError("SMTP_SECURITY debe ser starttls o ssl en producción.")

        if self.is_cookie_secure and not self.frontend_origin.strip().startswith("https://"):
            raise ValueError(
                "FRONTEND_ORIGIN debe usar HTTPS cuando COOKIE_SECURE "
                "está habilitado en producción."
            )

        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
