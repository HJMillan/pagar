from datetime import datetime
from uuid import UUID

from sqlalchemy import select, update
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

    async def replace_password(self, user_id: UUID, *, current_hash: str, new_hash: str) -> bool:
        """Return False if it changed meanwhile, so that a link is never used twice."""
        stmt = (
            update(User)
            .where(User.id == user_id, User.password_hash == current_hash)
            .values(password_hash=new_hash)
            .returning(User.id)
        )
        return (await self._db.execute(stmt)).scalar_one_or_none() is not None

    async def set_email_verified(self, user_id: UUID, verified_at: datetime) -> None:
        await self._db.execute(
            update(User)
            .where(User.id == user_id, User.email_verified_at.is_(None))
            .values(email_verified_at=verified_at)
        )

    async def add_settings(self, settings: UserSettings) -> UserSettings:
        self._db.add(settings)
        await self._db.flush()
        return settings

    async def get_settings_by_user_id(self, user_id: UUID) -> UserSettings | None:
        stmt = select(UserSettings).where(UserSettings.user_id == user_id)
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()
