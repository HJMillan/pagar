from collections.abc import AsyncGenerator
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool

from app.core.config import Settings, get_settings


class Base(DeclarativeBase):
    """Base declarative class for all SQLAlchemy models."""


def create_engine_for_settings(settings: Settings) -> AsyncEngine:
    engine_kwargs: dict[str, Any] = {
        "echo": False,
        "future": True,
        # Keeps amounts and concepts out of error messages (logs and Sentry)
        "hide_parameters": True,
    }
    if settings.database_pool_mode == "null_pool":
        engine_kwargs["poolclass"] = NullPool
    else:
        engine_kwargs["pool_pre_ping"] = True
    return create_async_engine(settings.database_url, **engine_kwargs)


_settings = get_settings()
engine: AsyncEngine = create_engine_for_settings(_settings)
async_session_factory: async_sessionmaker[AsyncSession] = async_sessionmaker(
    bind=engine,
    expire_on_commit=False,
    autoflush=False,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with async_session_factory() as session:
        yield session


async def check_database_connection() -> None:
    async with async_session_factory() as session:
        await session.execute(text("SELECT 1"))
