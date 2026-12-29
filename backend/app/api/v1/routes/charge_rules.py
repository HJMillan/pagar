from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, verify_csrf
from app.core.provinces import PROVINCES
from app.models.user import User
from app.schemas.charge_rule import (
    ChargeRuleCreateRequest,
    ChargeRuleResponse,
    ChargeRuleUpdateRequest,
)
from app.schemas.settings import ProvinceReferenceResponse
from app.services.charge_rule_service import ChargeRuleService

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


@router.get(
    "",
    response_model=list[ChargeRuleResponse],
    operation_id="listChargeRules",
)
async def list_charge_rules(
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[ChargeRuleResponse]:
    service = ChargeRuleService(db)
    return await service.list_rules(current_user.id)


@router.post(
    "",
    response_model=ChargeRuleResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="createChargeRule",
)
async def create_charge_rule(
    payload: ChargeRuleCreateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ChargeRuleResponse:
    service = ChargeRuleService(db)
    return await service.create_rule(current_user.id, payload)


@router.put(
    "/{rule_id}",
    response_model=ChargeRuleResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="updateChargeRule",
)
async def update_charge_rule(
    rule_id: UUID,
    payload: ChargeRuleUpdateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ChargeRuleResponse:
    service = ChargeRuleService(db)
    return await service.update_rule(rule_id, current_user.id, payload)


@router.delete(
    "/{rule_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
    operation_id="deleteChargeRule",
)
async def delete_charge_rule(
    rule_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    service = ChargeRuleService(db)
    await service.delete_rule(rule_id, current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
