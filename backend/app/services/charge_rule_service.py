from datetime import date
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ErrorCode
from app.core.money import PERCENTAGE_QUANT, format_decimal_str, round_percentage
from app.models.charge_rule import ChargeRule
from app.repositories.charge_rule_repository import ChargeRuleRepository
from app.schemas.charge_rule import (
    ChargeRuleCreateRequest,
    ChargeRuleResponse,
    ChargeRuleUpdateRequest,
)


def _validate_dates(valid_from: date | None, valid_to: date | None) -> None:
    if valid_from is not None and valid_to is not None and valid_to < valid_from:
        raise AppError(
            code=ErrorCode.CHARGE_RULE_INVALID_DATES,
            message="La fecha de fin de vigencia no puede ser anterior a la de inicio.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            details={
                "valid_from": valid_from.isoformat(),
                "valid_to": valid_to.isoformat(),
            },
        )


def _to_charge_rule_response(rule: ChargeRule) -> ChargeRuleResponse:
    return ChargeRuleResponse(
        id=rule.id,
        code=rule.code,
        name=rule.name,
        percentage=format_decimal_str(rule.percentage, PERCENTAGE_QUANT),
        calculation_base=rule.calculation_base,  # type: ignore[arg-type]
        applies_to_currency=rule.applies_to_currency,  # type: ignore[arg-type]
        applies_to_origins=list(rule.applies_to_origins),  # type: ignore[arg-type]
        applies_to_settlements=list(rule.applies_to_settlements),  # type: ignore[arg-type]
        valid_from=rule.valid_from,
        valid_to=rule.valid_to,
        sort_order=rule.sort_order,
        active=rule.active,
        created_at=rule.created_at,
        updated_at=rule.updated_at,
    )


class ChargeRuleService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._repo = ChargeRuleRepository(db)

    async def list_rules(self, user_id: UUID) -> list[ChargeRuleResponse]:
        rules = await self._repo.list_by_user(user_id)
        return [_to_charge_rule_response(rule) for rule in rules]

    async def _get_owned_rule(self, rule_id: UUID, user_id: UUID) -> ChargeRule:
        rule = await self._repo.get_by_id_for_user(rule_id, user_id)
        if rule is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Regla fiscal no encontrada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return rule

    async def create_rule(
        self, user_id: UUID, payload: ChargeRuleCreateRequest
    ) -> ChargeRuleResponse:
        _validate_dates(payload.valid_from, payload.valid_to)
        rule = ChargeRule(
            user_id=user_id,
            code=payload.code.strip().upper(),
            name=payload.name.strip(),
            percentage=round_percentage(payload.percentage),
            calculation_base=payload.calculation_base,
            applies_to_currency=payload.applies_to_currency,
            applies_to_origins=list(dict.fromkeys(payload.applies_to_origins)),
            applies_to_settlements=list(dict.fromkeys(payload.applies_to_settlements)),
            valid_from=payload.valid_from,
            valid_to=payload.valid_to,
            sort_order=payload.sort_order,
            active=payload.active,
        )
        await self._repo.create(rule)
        await self._db.commit()
        await self._db.refresh(rule)
        return _to_charge_rule_response(rule)

    async def update_rule(
        self, rule_id: UUID, user_id: UUID, payload: ChargeRuleUpdateRequest
    ) -> ChargeRuleResponse:
        rule = await self._get_owned_rule(rule_id, user_id)

        fields_set = payload.model_fields_set
        next_valid_from = payload.valid_from if "valid_from" in fields_set else rule.valid_from
        next_valid_to = payload.valid_to if "valid_to" in fields_set else rule.valid_to
        _validate_dates(next_valid_from, next_valid_to)

        if payload.name is not None:
            rule.name = payload.name.strip()
        if payload.percentage is not None:
            rule.percentage = round_percentage(payload.percentage)
        if payload.calculation_base is not None:
            rule.calculation_base = payload.calculation_base
        if payload.applies_to_currency is not None:
            rule.applies_to_currency = payload.applies_to_currency
        if payload.applies_to_origins is not None:
            rule.applies_to_origins = list(dict.fromkeys(payload.applies_to_origins))
        if payload.applies_to_settlements is not None:
            rule.applies_to_settlements = list(dict.fromkeys(payload.applies_to_settlements))
        if "valid_from" in fields_set:
            rule.valid_from = payload.valid_from
        if "valid_to" in fields_set:
            rule.valid_to = payload.valid_to
        if payload.sort_order is not None:
            rule.sort_order = payload.sort_order
        if payload.active is not None:
            rule.active = payload.active

        await self._db.commit()
        await self._db.refresh(rule)
        return _to_charge_rule_response(rule)

    async def delete_rule(self, rule_id: UUID, user_id: UUID) -> None:
        rule = await self._get_owned_rule(rule_id, user_id)
        await self._repo.delete(rule)
        await self._db.commit()
