from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, verify_csrf
from app.models.user import User
from app.schemas.tag import TagCreateRequest, TagResponse, TagUpdateRequest
from app.services.tag_service import TagService

router = APIRouter(prefix="/tags", tags=["tags"])


@router.get("", response_model=list[TagResponse], operation_id="listTags")
async def list_tags(
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[TagResponse]:
    service = TagService(db)
    tags = await service.list_tags(current_user.id)
    return [TagResponse.model_validate(item) for item in tags]


@router.post(
    "",
    response_model=TagResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="createTag",
)
async def create_tag(
    payload: TagCreateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> TagResponse:
    service = TagService(db)
    tag = await service.create_tag(current_user.id, payload)
    return TagResponse.model_validate(tag)


@router.put(
    "/{tag_id}",
    response_model=TagResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="updateTag",
)
async def update_tag(
    tag_id: UUID,
    payload: TagUpdateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> TagResponse:
    service = TagService(db)
    tag = await service.update_tag(tag_id, current_user.id, payload)
    return TagResponse.model_validate(tag)


@router.delete(
    "/{tag_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
    operation_id="deleteTag",
)
async def delete_tag(
    tag_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    service = TagService(db)
    await service.delete_tag(tag_id, current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
