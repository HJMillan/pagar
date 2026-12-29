from fastapi import APIRouter, status
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import get_settings
from app.core.database import check_database_connection
from app.core.errors import AppError, ErrorCode
from app.schemas.health import DatabaseHealthResponse, HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse, operation_id="getHealth")
async def get_health() -> HealthResponse:
    settings = get_settings()
    return HealthResponse(
        status="ok",
        service="pag.ar-api",
        version="0.1.0",
        environment=settings.env,
    )


@router.get(
    "/health/database",
    response_model=DatabaseHealthResponse,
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
