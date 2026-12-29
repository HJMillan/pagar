from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.errors import AppError, ErrorCode
from app.core.money import ALLOWED_COLOR_TOKENS
from app.models.card import Card
from app.repositories.card_repository import CardRepository
from app.schemas.card import CardCreateRequest, CardResponse, CardUpdateRequest


def _validate_color_token(color_token: str) -> None:
    if color_token not in ALLOWED_COLOR_TOKENS:
        raise AppError(
            code=ErrorCode.COMMON_VALIDATION_ERROR,
            message="Token de color inválido. Usá un token de la paleta definida.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            details={"color_token": color_token},
        )


def _to_card_response(card: Card) -> CardResponse:
    return CardResponse(
        id=card.id,
        name=card.name,
        closing_day=card.closing_day,
        due_day=card.due_day,
        color_token=card.color_token,
        created_at=card.created_at,
        updated_at=card.updated_at,
    )


class CardService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._repo = CardRepository(db)

    async def list_cards(self, user_id: UUID) -> list[CardResponse]:
        cards = await self._repo.list_by_user(user_id)
        return [_to_card_response(card) for card in cards]

    async def _get_owned_card(self, card_id: UUID, user_id: UUID) -> Card:
        card = await self._repo.get_by_id_for_user(card_id, user_id)
        if card is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Tarjeta no encontrada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return card

    async def create_card(self, user_id: UUID, payload: CardCreateRequest) -> CardResponse:
        _validate_color_token(payload.color_token)
        name = payload.name.strip()
        if await self._repo.exists_active_name(user_id, name):
            raise AppError(
                code=ErrorCode.COMMON_CONFLICT,
                message="Ya existe una tarjeta activa con ese nombre.",
                status_code=status.HTTP_409_CONFLICT,
            )
        card = Card(
            user_id=user_id,
            name=name,
            closing_day=payload.closing_day,
            due_day=payload.due_day,
            color_token=payload.color_token,
        )
        await self._repo.create(card)
        await self._db.commit()
        await self._db.refresh(card)
        return _to_card_response(card)

    async def update_card(
        self, card_id: UUID, user_id: UUID, payload: CardUpdateRequest
    ) -> CardResponse:
        card = await self._get_owned_card(card_id, user_id)
        if payload.color_token is not None:
            _validate_color_token(payload.color_token)
            card.color_token = payload.color_token
        if payload.name is not None:
            name = payload.name.strip()
            if await self._repo.exists_active_name(user_id, name, exclude_id=card.id):
                raise AppError(
                    code=ErrorCode.COMMON_CONFLICT,
                    message="Ya existe una tarjeta activa con ese nombre.",
                    status_code=status.HTTP_409_CONFLICT,
                )
            card.name = name
        if payload.closing_day is not None:
            card.closing_day = payload.closing_day
        if payload.due_day is not None:
            card.due_day = payload.due_day
        await self._db.commit()
        await self._db.refresh(card)
        return _to_card_response(card)

    async def delete_card(self, card_id: UUID, user_id: UUID) -> None:
        card = await self._get_owned_card(card_id, user_id)
        await self._repo.soft_delete(card, utc_now())
        await self._db.commit()
