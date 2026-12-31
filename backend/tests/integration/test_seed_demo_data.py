from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.jobs.seed_demo_data import seed_user
from app.models.card import Card, CardStatement, InstallmentPlan
from app.models.exchange_rate import ExchangeRate
from app.models.expense import Expense, ExpenseCharge
from app.models.income import Income
from app.models.tag import Tag
from app.services.auth_service import AuthService


async def _count(db: AsyncSession, model: type, user_id: object | None = None) -> int:
    query = select(func.count()).select_from(model)
    if user_id is not None:
        query = query.where(model.user_id == user_id)
    return int((await db.execute(query)).scalar_one())


async def test_seed_demo_data_is_idempotent_and_math_consistent(db_session: AsyncSession) -> None:
    auth_service = AuthService(db_session, get_settings())
    user = await auth_service._create_user_with_defaults(
        name="Demo", email="demo-seed@pag.ar", password="StrongPassword123!",
        role="user", province_code="AR-C",
    )
    await db_session.commit()

    await seed_user(db_session, user.id)
    await db_session.commit()
    first_counts = (
        await _count(db_session, Expense, user.id),
        await _count(db_session, Income, user.id),
        await _count(db_session, CardStatement, user.id),
        await _count(db_session, ExchangeRate),
    )

    # Second run must not duplicate anything (deterministic UUIDv5 + ON CONFLICT DO NOTHING).
    await seed_user(db_session, user.id)
    await db_session.commit()

    assert await _count(db_session, Expense, user.id) == first_counts[0] == 12
    assert await _count(db_session, Income, user.id) == first_counts[1] == 6
    assert await _count(db_session, CardStatement, user.id) == first_counts[2] == 36
    assert await _count(db_session, ExchangeRate) == first_counts[3] > 200
    assert await _count(db_session, Card, user.id) == 3
    assert await _count(db_session, Tag, user.id) == 8
    assert await _count(db_session, InstallmentPlan, user.id) == 1

    expenses = (
        await db_session.execute(select(Expense).where(Expense.user_id == user.id))
    ).scalars().all()
    for expense in expenses:
        assert expense.total_ars == expense.base_amount_ars + expense.charges_ars
        charges = (
            await db_session.execute(
                select(func.coalesce(func.sum(ExpenseCharge.amount_ars), Decimal("0.00"))).where(
                    ExpenseCharge.expense_id == expense.id
                )
            )
        ).scalar_one()
        assert Decimal(charges) == expense.charges_ars
        if expense.currency == "USD":
            assert expense.statement_id is not None
            assert expense.exchange_rate is not None
            assert expense.charges_ars > Decimal("0.00")
