from pydantic import BaseModel


class AuthConfigResponse(BaseModel):
    public_registration_enabled: bool
