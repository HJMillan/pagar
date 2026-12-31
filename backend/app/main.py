from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.errors import (
    RequestIdMiddleware,
    SecurityHeadersMiddleware,
    register_exception_handlers,
)
from app.core.observability import APP_VERSION, init_sentry


def create_app() -> FastAPI:
    settings = get_settings()
    init_sentry(settings)

    application = FastAPI(
        title="pag.ar API",
        version=APP_VERSION,
        description="API REST para gestión de gastos personales en ARS y USD.",
        openapi_url="/api/v1/openapi.json" if settings.env != "production" else None,
        docs_url="/api/v1/docs" if settings.env != "production" else None,
        redoc_url=None,
    )

    application.add_middleware(RequestIdMiddleware)
    application.add_middleware(SecurityHeadersMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.frontend_origin],
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-CSRF-Token", "Authorization"],
    )

    register_exception_handlers(application)
    application.include_router(api_router)
    return application


app = create_app()
