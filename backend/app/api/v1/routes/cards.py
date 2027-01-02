from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, verify_csrf
from app.models.user import User
from app.schemas.card import CardCreateRequest, CardResponse, CardUpdateRequest
from app.schemas.card_statement import CardStatementForDateResponse
from app.services.card_service import CardService

router = APIRouter(prefix="/cards", tags=["cards"])


@router.get("", response_model=list[CardResponse], operation_id="listCards")
async def list_cards(
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[CardResponse]:
    service = CardService(db)
    return await service.list_cards(current_user.id)


@router.post(
    "",
    response_model=CardResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="createCard",
)
async def create_card(
    payload: CardCreateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> CardResponse:
    service = CardService(db)
    return await service.create_card(current_user.id, payload)


@router.get(
    "/{card_id}/statement-for-date",
    response_model=CardStatementForDateResponse,
    operation_id="getCardStatementForDate",
)
async def get_card_statement_for_date(
    card_id: UUID,
    expense_date: date,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> CardStatementForDateResponse:
    return await CardService(db).get_statement_for_date(card_id, current_user.id, expense_date)


@router.put(
    "/{card_id}",
    response_model=CardResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="updateCard",
)
async def update_card(
    card_id: UUID,
    payload: CardUpdateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> CardResponse:
    service = CardService(db)
    return await service.update_card(card_id, current_user.id, payload)


@router.delete(
    "/{card_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
    operation_id="deleteCard",
)
async def delete_card(
    card_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    service = CardService(db)
    await service.delete_card(card_id, current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
