from datetime import date
from decimal import Decimal
from uuid import uuid4

from app.core.money import signed_expense_value
from app.models.category import Category
from app.models.expense import Expense
from app.repositories.expense_repository import ExpenseGroup
from app.services.analytics_service import compute_category_breakdown, compute_totals
from app.services.card_statement_service import _aggregate_statement_expenses


def _as_group(expense: Expense) -> ExpenseGroup:
    def signed(amount: Decimal) -> Decimal:
        return signed_expense_value(amount, expense.entry_type)

    return ExpenseGroup(
        month=expense.expense_date.replace(day=1),
        category_id=expense.category_id,
        category_name=expense.category.name,
        color_token=expense.category.color_token,
        currency=expense.currency,
        expense_origin=expense.expense_origin,
        total_ars=signed(expense.total_ars),
        amount=signed(expense.amount),
        charges_ars=signed(expense.charges_ars),
        expense_count=1,
        first_date=expense.expense_date,
        last_date=expense.expense_date,
    )


def test_signed_expense_value() -> None:
    assert signed_expense_value(Decimal("100.00"), "expense") == Decimal("100.00")
    assert signed_expense_value(Decimal("100.00"), "refund") == Decimal("-100.00")


def test_totals_breakdown_and_statement_aggregate_with_refund() -> None:
    cat = Category(id=uuid4(), user_id=uuid4(), name="Compras", color_token="category-1")
    e1 = Expense(
        id=uuid4(),
        user_id=cat.user_id,
        category_id=cat.id,
        concept="Compra ARS",
        amount=Decimal("100000.00"),
        currency="ARS",
        entry_type="expense",
        payment_method="credit_card",
        expense_date=date(2026, 12, 5),
        base_amount_ars=Decimal("100000.00"),
        charges_ars=Decimal("0.00"),
        total_ars=Decimal("100000.00"),
        status="confirmed",
    )
    e1.category = cat
    r1 = Expense(
        id=uuid4(),
        user_id=cat.user_id,
        category_id=cat.id,
        concept="Reintegro promo",
        amount=Decimal("25000.00"),
        currency="ARS",
        entry_type="refund",
        parent_expense_id=e1.id,
        payment_method="credit_card",
        expense_date=date(2026, 12, 10),
        base_amount_ars=Decimal("25000.00"),
        charges_ars=Decimal("0.00"),
        total_ars=Decimal("25000.00"),
        status="confirmed",
    )
    r1.category = cat
    u1 = Expense(
        id=uuid4(),
        user_id=cat.user_id,
        category_id=cat.id,
        concept="Servicio USD",
        amount=Decimal("50.00"),
        currency="USD",
        entry_type="expense",
        payment_method="credit_card",
        expense_origin="foreign_digital_service",
        usd_settlement="ars_card",
        expense_date=date(2026, 12, 12),
        exchange_rate=Decimal("1000.0000"),
        base_amount_ars=Decimal("50000.00"),
        charges_ars=Decimal("26500.00"),
        total_ars=Decimal("76500.00"),
        status="pending_confirmation",
    )
    u1.category = cat
    ru1 = Expense(
        id=uuid4(),
        user_id=cat.user_id,
        category_id=cat.id,
        concept="Devolución USD",
        amount=Decimal("10.00"),
        currency="USD",
        entry_type="refund",
        payment_method="credit_card",
        expense_origin="foreign_digital_service",
        usd_settlement="ars_card",
        expense_date=date(2026, 12, 14),
        exchange_rate=Decimal("1000.0000"),
        base_amount_ars=Decimal("10000.00"),
        charges_ars=Decimal("5300.00"),
        total_ars=Decimal("15300.00"),
        status="pending_confirmation",
    )
    ru1.category = cat

    totals = compute_totals([_as_group(exp) for exp in (e1, r1, u1, ru1)])
    assert totals.ars_only_expenses_ars == "75000.00"
    assert totals.usd_capital_usd == "40.00"
    assert totals.usd_taxes_ars == "21200.00"
    assert totals.usd_equivalent_ars == "61200.00"
    assert totals.total_equivalent_ars == "136200.00"

    cats = compute_category_breakdown([_as_group(e1), _as_group(r1)])
    assert cats[0].total_ars == "75000.00"
    assert cats[0].percentage == "100.00"

    total_ars, total_usd, pending_usd, active_count = _aggregate_statement_expenses(
        [e1, r1, u1, ru1]
    )
    assert total_ars == Decimal("136200.00")
    assert total_usd == Decimal("40.00")
    assert pending_usd == 2
    assert active_count == 4
