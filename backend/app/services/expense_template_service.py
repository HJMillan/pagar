from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.errors import AppError, ErrorCode
from app.core.money import MONEY_QUANT, format_decimal_str, round_money
from app.models.expense_template import ExpenseTemplate
from app.repositories.card_repository import CardRepository
from app.repositories.category_repository import CategoryRepository
from app.repositories.expense_template_repository import ExpenseTemplateRepository
from app.repositories.tag_repository import TagRepository
from app.schemas.expense_template import (
    ExpenseTemplateCreateRequest,
    ExpenseTemplateResponse,
    ExpenseTemplateUpdateRequest,
)


def _to_response(template: ExpenseTemplate) -> ExpenseTemplateResponse:
    return ExpenseTemplateResponse(
        id=template.id,
        name=template.name,
        concept=template.concept,
        amount=(
            format_decimal_str(template.amount, MONEY_QUANT)
            if template.amount is not None
            else None
        ),
        currency=template.currency,  # type: ignore[arg-type]
        category_id=template.category_id,
        card_id=template.card_id,
        payment_method=template.payment_method,  # type: ignore[arg-type]
        expense_origin=template.expense_origin,  # type: ignore[arg-type]
        usd_settlement=template.usd_settlement,  # type: ignore[arg-type]
        tag_ids=[UUID(raw) for raw in (template.tag_ids or [])],
        notes=template.notes,
        created_at=template.created_at,
        updated_at=template.updated_at,
    )


class ExpenseTemplateService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._templates = ExpenseTemplateRepository(db)
        self._categories = CategoryRepository(db)
        self._cards = CardRepository(db)
        self._tags = TagRepository(db)

    async def _validate_refs(
        self,
        user_id: UUID,
        category_id: UUID | None,
        card_id: UUID | None,
        tag_ids: list[UUID],
    ) -> list[str]:
        if category_id is not None:
            category = await self._categories.get_by_id_for_user(category_id, user_id)
            if category is None:
                raise AppError(
                    code=ErrorCode.COMMON_NOT_FOUND,
                    message="Categoría no encontrada.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
        if card_id is not None:
            card = await self._cards.get_by_id_for_user(card_id, user_id)
            if card is None:
                raise AppError(
                    code=ErrorCode.COMMON_NOT_FOUND,
                    message="Tarjeta no encontrada.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
        unique_ids = list(dict.fromkeys(tag_ids))
        if unique_ids:
            found = await self._tags.get_many_by_ids_for_user(unique_ids, user_id)
            if len(found) != len(unique_ids):
                raise AppError(
                    code=ErrorCode.COMMON_NOT_FOUND,
                    message="Una o más etiquetas no existen o no te pertenecen.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
        return [str(tag_id) for tag_id in unique_ids]

    async def list_templates(self, user_id: UUID) -> list[ExpenseTemplateResponse]:
        items = await self._templates.list_by_user(user_id)
        return [_to_response(item) for item in items]

    async def get_template(self, template_id: UUID, user_id: UUID) -> ExpenseTemplate:
        template = await self._templates.get_by_id_for_user(template_id, user_id)
        if template is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Plantilla no encontrada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return template

    async def create_template(
        self, user_id: UUID, payload: ExpenseTemplateCreateRequest
    ) -> ExpenseTemplateResponse:
        name = payload.name.strip()
        if await self._templates.exists_active_name(user_id, name):
            raise AppError(
                code=ErrorCode.COMMON_CONFLICT,
                message="Ya existe una plantilla activa con ese nombre.",
                status_code=status.HTTP_409_CONFLICT,
            )
        tag_id_strs = await self._validate_refs(
            user_id, payload.category_id, payload.card_id, payload.tag_ids
        )

        template = ExpenseTemplate(
            user_id=user_id,
            name=name,
            concept=payload.concept.strip(),
            amount=round_money(payload.amount) if payload.amount is not None else None,
            currency=payload.currency,
            category_id=payload.category_id,
            card_id=payload.card_id,
            payment_method=payload.payment_method,
            expense_origin=payload.expense_origin if payload.currency == "USD" else None,
            usd_settlement=payload.usd_settlement if payload.currency == "USD" else None,
            tag_ids=tag_id_strs,
            notes=payload.notes.strip() if payload.notes else None,
        )
        await self._templates.create(template)
        await self._db.commit()
        await self._db.refresh(template)
        return _to_response(template)

    async def update_template(
        self,
        template_id: UUID,
        user_id: UUID,
        payload: ExpenseTemplateUpdateRequest,
    ) -> ExpenseTemplateResponse:
        template = await self.get_template(template_id, user_id)
        if payload.name is not None:
            name = payload.name.strip()
            if await self._templates.exists_active_name(user_id, name, exclude_id=template.id):
                raise AppError(
                    code=ErrorCode.COMMON_CONFLICT,
                    message="Ya existe una plantilla activa con ese nombre.",
                    status_code=status.HTTP_409_CONFLICT,
                )
            template.name = name

        if (
            payload.category_id is not None
            or payload.card_id is not None
            or payload.tag_ids is not None
        ):
            validated_tag_ids = await self._validate_refs(
                user_id,
                payload.category_id,
                payload.card_id,
                payload.tag_ids if payload.tag_ids is not None else [],
            )
            if payload.category_id is not None:
                template.category_id = payload.category_id
            if payload.card_id is not None:
                template.card_id = payload.card_id
            if payload.tag_ids is not None:
                template.tag_ids = validated_tag_ids

        if payload.concept is not None:
            template.concept = payload.concept.strip()
        if payload.amount is not None:
            template.amount = round_money(payload.amount)
        if payload.currency is not None:
            template.currency = payload.currency
        if payload.payment_method is not None:
            template.payment_method = payload.payment_method
        if payload.expense_origin is not None:
            template.expense_origin = payload.expense_origin
        if payload.usd_settlement is not None:
            template.usd_settlement = payload.usd_settlement
        if payload.notes is not None:
            template.notes = payload.notes.strip() or None

        await self._db.commit()
        await self._db.refresh(template)
        return _to_response(template)

    async def delete_template(self, template_id: UUID, user_id: UUID) -> None:
        template = await self.get_template(template_id, user_id)
        await self._templates.soft_delete(template, utc_now())
        await self._db.commit()
