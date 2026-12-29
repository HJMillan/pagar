from fastapi import APIRouter, Depends

from app.core.deps import get_current_user
from app.core.provinces import PROVINCES
from app.models.user import User
from app.schemas.settings import ProvinceReferenceResponse

router = APIRouter(prefix="/charge-rules", tags=["charge-rules"])


@router.get(
    "/provinces",
    response_model=list[ProvinceReferenceResponse],
    operation_id="listProvinces",
)
async def list_provinces(
    _current_user: User = Depends(get_current_user),  # noqa: B008
) -> list[ProvinceReferenceResponse]:
    return [
        ProvinceReferenceResponse(
            code=province.code,
            name=province.name,
            default_iibb_percentage=f"{province.default_iibb_percentage:.2f}",
        )
        for province in PROVINCES
    ]
