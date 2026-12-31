from fastapi import APIRouter, Depends, status
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import get_settings
from app.core.database import check_database_connection
from app.core.deps import enforce_rate_limit
from app.core.errors import AppError, ErrorCode
from app.core.observability import APP_VERSION
from app.schemas.health import DatabaseHealthResponse, HealthResponse

router = APIRouter(tags=["health"])

_health_db_rate_limit = enforce_rate_limit(
    scope="health_db",
    max_requests_getter=lambda s: s.rate_limit_health_db_max,
    window_seconds_getter=lambda s: s.rate_limit_health_db_window_seconds,
    by_user=False,
)


@router.get("/health", response_model=HealthResponse, operation_id="getHealth")
async def get_health() -> HealthResponse:
    settings = get_settings()
    return HealthResponse(
        status="ok",
        service="pag.ar-api",
        version=APP_VERSION,
        environment=settings.env,
    )


@router.get(
    "/health/database",
    response_model=DatabaseHealthResponse,
    dependencies=[Depends(_health_db_rate_limit)],
    operation_id="getDatabaseHealth",
)
async def get_database_health() -> DatabaseHealthResponse:
    try:
        await check_database_connection()
    except (SQLAlchemyError, OSError) as exc:
        raise AppError(
            code=ErrorCode.COMMON_SERVICE_UNAVAILABLE,
            message="No se pudo conectar con la base de datos.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        ) from exc
    return DatabaseHealthResponse(status="ok", database="connected")
