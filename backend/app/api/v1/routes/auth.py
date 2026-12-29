from fastapi import APIRouter

from app.core.config import get_settings
from app.schemas.auth import AuthConfigResponse

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/config", response_model=AuthConfigResponse, operation_id="getAuthConfig")
async def get_auth_config() -> AuthConfigResponse:
    settings = get_settings()
    return AuthConfigResponse(
        public_registration_enabled=settings.allow_public_registration,
    )
