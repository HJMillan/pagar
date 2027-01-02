import re
from enum import StrEnum
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.responses import Response

from app.core.observability import capture_exception


class ErrorCode(StrEnum):
    # COMMON
    COMMON_VALIDATION_ERROR = "COMMON_VALIDATION_ERROR"
    COMMON_NOT_FOUND = "COMMON_NOT_FOUND"
    COMMON_CONFLICT = "COMMON_CONFLICT"
    COMMON_SERVICE_UNAVAILABLE = "COMMON_SERVICE_UNAVAILABLE"
    COMMON_INTERNAL_ERROR = "COMMON_INTERNAL_ERROR"

    # AUTH
    AUTH_INVALID_CREDENTIALS = "AUTH_INVALID_CREDENTIALS"
    AUTH_UNAUTHORIZED = "AUTH_UNAUTHORIZED"
    AUTH_FORBIDDEN = "AUTH_FORBIDDEN"
    AUTH_CSRF_INVALID = "AUTH_CSRF_INVALID"
    AUTH_RATE_LIMITED = "AUTH_RATE_LIMITED"
    AUTH_REGISTRATION_DISABLED = "AUTH_REGISTRATION_DISABLED"
    AUTH_INVALID_CRON_SECRET = "AUTH_INVALID_CRON_SECRET"  # noqa: S105
    AUTH_WRONG_PASSWORD = "AUTH_WRONG_PASSWORD"  # noqa: S105
    AUTH_INVALID_LINK = "AUTH_INVALID_LINK"
    AUTH_EMAIL_DISABLED = "AUTH_EMAIL_DISABLED"
    AUTH_EMAIL_FAILED = "AUTH_EMAIL_FAILED"
    AUTH_LAST_ADMIN = "AUTH_LAST_ADMIN"

    # EXPENSE
    EXPENSE_INVALID_USD_FIELDS = "EXPENSE_INVALID_USD_FIELDS"
    EXPENSE_CARD_REQUIRED = "EXPENSE_CARD_REQUIRED"
    EXPENSE_STATEMENT_PAID = "EXPENSE_STATEMENT_PAID"
    EXPENSE_PLAN_MANAGED = "EXPENSE_PLAN_MANAGED"
    EXPENSE_INVALID_REFUND = "EXPENSE_INVALID_REFUND"

    # STATEMENT
    STATEMENT_INVALID_TRANSITION = "STATEMENT_INVALID_TRANSITION"
    STATEMENT_RATE_REQUIRED = "STATEMENT_RATE_REQUIRED"

    # INSTALLMENT
    INSTALLMENT_INVALID_RANGE = "INSTALLMENT_INVALID_RANGE"
    INSTALLMENT_ALREADY_CANCELLED = "INSTALLMENT_ALREADY_CANCELLED"

    # RATE
    RATE_NOT_AVAILABLE = "RATE_NOT_AVAILABLE"
    RATE_SYNC_FAILED = "RATE_SYNC_FAILED"

    # CHARGE_RULE
    CHARGE_RULE_INVALID_DATES = "CHARGE_RULE_INVALID_DATES"

    # CSV
    CSV_INVALID_FORMAT = "CSV_INVALID_FORMAT"
    CSV_VALIDATION_FAILED = "CSV_VALIDATION_FAILED"

    # RECURRING & REMINDERS
    RECURRING_ALREADY_GENERATED = "RECURRING_ALREADY_GENERATED"
    RECURRING_INACTIVE = "RECURRING_INACTIVE"
    REMINDER_INVALID_TRANSITION = "REMINDER_INVALID_TRANSITION"


class AppError(Exception):
    def __init__(
        self,
        code: ErrorCode,
        message: str,
        status_code: int = status.HTTP_400_BAD_REQUEST,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}


def get_request_id(request: Request) -> str:
    return getattr(request.state, "request_id", f"req_{uuid4().hex}")


def build_error_payload(
    *,
    code: ErrorCode,
    message: str,
    request_id: str,
    details: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return {
        "error": {
            "code": code.value,
            "message": message,
            "details": details or {},
            "request_id": request_id,
        }
    }


_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


class RequestIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(
        self, request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        incoming = request.headers.get("X-Request-ID", "")
        request_id = incoming if _REQUEST_ID_RE.match(incoming) else f"req_{uuid4().hex}"
        request.state.request_id = request_id
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        return response


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(
        self, request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
        )
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
            if not request.url.path.startswith("/api/v1/docs"):
                response.headers.setdefault(
                    "Content-Security-Policy",
                    "default-src 'none'; frame-ancestors 'none'",
                )
        return response


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=build_error_payload(
                code=exc.code,
                message=exc.message,
                details=exc.details,
                request_id=get_request_id(request),
            ),
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        sanitized_errors = [
            {k: v for k, v in err.items() if k != "input"}
            if isinstance(err, dict)
            else err
            for err in jsonable_encoder(exc.errors())
        ]
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content=build_error_payload(
                code=ErrorCode.COMMON_VALIDATION_ERROR,
                message="Los datos enviados no son válidos.",
                details={"errors": sanitized_errors},
                request_id=get_request_id(request),
            ),
        )

    @app.exception_handler(DataError)
    async def data_error_handler(request: Request, exc: DataError) -> JSONResponse:
        """PostgreSQL rejected a value, such as text with a NUL character."""
        request_id = get_request_id(request)
        capture_exception(exc, tags={"request_id": request_id, "path": request.url.path})
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content=build_error_payload(
                code=ErrorCode.COMMON_VALIDATION_ERROR,
                message="Uno de los datos tiene un valor que no se puede guardar.",
                request_id=request_id,
            ),
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        code_map = {
            status.HTTP_401_UNAUTHORIZED: ErrorCode.AUTH_UNAUTHORIZED,
            status.HTTP_403_FORBIDDEN: ErrorCode.AUTH_FORBIDDEN,
            status.HTTP_404_NOT_FOUND: ErrorCode.COMMON_NOT_FOUND,
            status.HTTP_409_CONFLICT: ErrorCode.COMMON_CONFLICT,
            status.HTTP_429_TOO_MANY_REQUESTS: ErrorCode.AUTH_RATE_LIMITED,
            status.HTTP_503_SERVICE_UNAVAILABLE: ErrorCode.COMMON_SERVICE_UNAVAILABLE,
        }
        code = code_map.get(exc.status_code, ErrorCode.COMMON_INTERNAL_ERROR)
        message = exc.detail if isinstance(exc.detail, str) else "Error en la solicitud."
        return JSONResponse(
            status_code=exc.status_code,
            content=build_error_payload(
                code=code,
                message=message,
                request_id=get_request_id(request),
            ),
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        request_id = get_request_id(request)
        capture_exception(
            exc,
            tags={"request_id": request_id, "path": request.url.path},
        )
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=build_error_payload(
                code=ErrorCode.COMMON_INTERNAL_ERROR,
                message="Ocurrió un error interno inesperado.",
                request_id=request_id,
            ),
        )
