import os
from collections.abc import AsyncGenerator

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

os.environ.setdefault("DATABASE_POOL_MODE", "null_pool")

from app.core.clock import reset_clock_provider  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.core.database import get_db  # noqa: E402
from app.main import app  # noqa: E402

TRUNCATE_SQL = text(
    "TRUNCATE TABLE exchange_rates, expense_charges, expense_tags, expenses, expense_templates, "
    "installment_plans, card_statements, cards, tags, charge_rules, categories, "
    "rate_limit_buckets, login_attempts, refresh_tokens, user_settings, users "
    "RESTART IDENTITY CASCADE"
)


@pytest.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    settings = get_settings()
    test_engine = create_async_engine(settings.database_url, poolclass=NullPool, future=True)
    session_factory = async_sessionmaker(
        bind=test_engine,
        expire_on_commit=False,
        autoflush=False,
    )
    async with session_factory() as session:
        await session.execute(TRUNCATE_SQL)
        await session.commit()
        yield session
        await session.rollback()
        await session.execute(TRUNCATE_SQL)
        await session.commit()
    await test_engine.dispose()
    reset_clock_provider()


@pytest.fixture
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as async_client:
        yield async_client
    app.dependency_overrides.clear()
