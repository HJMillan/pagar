from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.core.errors import AppError, ErrorCode
from app.models.user import User
from app.repositories.category_repository import CategoryRepository
from app.schemas.category import CategoryResponse

router = APIRouter(prefix="/categories", tags=["categories"])


@router.get("", response_model=list[CategoryResponse], operation_id="listCategories")
async def list_categories(
    current_user: User = Depends(get_current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[CategoryResponse]:
    repo = CategoryRepository(db)
    categories = await repo.list_by_user(current_user.id)
    return [CategoryResponse.model_validate(item) for item in categories]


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
    repo = CategoryRepository(db)
    category = await repo.get_by_id_for_user(category_id, current_user.id)
    if category is None:
        raise AppError(
            code=ErrorCode.COMMON_NOT_FOUND,
            message="Categoría no encontrada.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return CategoryResponse.model_validate(category)
