from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, verify_csrf
from app.models.user import User
from app.schemas.category import CategoryCreateRequest, CategoryResponse, CategoryUpdateRequest
from app.services.category_service import CategoryService

router = APIRouter(prefix="/categories", tags=["categories"])


@router.get("", response_model=list[CategoryResponse], operation_id="listCategories")
async def list_categories(
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[CategoryResponse]:
    service = CategoryService(db)
    categories = await service.list_categories(current_user.id)
    return [CategoryResponse.model_validate(item) for item in categories]


@router.post(
    "",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
    operation_id="createCategory",
)
async def create_category(
    payload: CategoryCreateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> CategoryResponse:
    service = CategoryService(db)
    category = await service.create_category(current_user.id, payload)
    return CategoryResponse.model_validate(category)


@router.get(
    "/{category_id}",
    response_model=CategoryResponse,
    operation_id="getCategory",
)
async def get_category(
    category_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> CategoryResponse:
    service = CategoryService(db)
    category = await service.get_category(category_id, current_user.id)
    return CategoryResponse.model_validate(category)


@router.put(
    "/{category_id}",
    response_model=CategoryResponse,
    dependencies=[Depends(verify_csrf)],
    operation_id="updateCategory",
)
async def update_category(
    category_id: UUID,
    payload: CategoryUpdateRequest,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> CategoryResponse:
    service = CategoryService(db)
    category = await service.update_category(category_id, current_user.id, payload)
    return CategoryResponse.model_validate(category)


@router.delete(
    "/{category_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
    operation_id="deleteCategory",
)
async def delete_category(
    category_id: UUID,
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    service = CategoryService(db)
    await service.delete_category(category_id, current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
