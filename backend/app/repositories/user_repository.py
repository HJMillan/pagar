from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User, UserSettings


class UserRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def get_by_id(self, user_id: UUID) -> User | None:
        stmt = select(User).where(User.id == user_id)
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_email(self, email: str) -> User | None:
        stmt = select(User).where(User.email == email.lower().strip())
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def add_user(self, user: User) -> User:
        self._db.add(user)
        await self._db.flush()
        return user

    async def add_settings(self, settings: UserSettings) -> UserSettings:
        self._db.add(settings)
        await self._db.flush()
        return settings

    async def get_settings_by_user_id(self, user_id: UUID) -> UserSettings | None:
        stmt = select(UserSettings).where(UserSettings.user_id == user_id)
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()
