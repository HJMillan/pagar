"""Bulk totals must match the loaded expenses, and queries must not grow with the data."""

import csv
import io
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import get_settings
from app.core.money import signed_expense_value, today_ar
from app.models.expense import Expense
from app.repositories.expense_repository import ExpenseRepository
from app.services.auth_service import AuthService

SUMMARY_FIELDS = (
    "total_ars",
    "total_usd_capital",
    "pending_usd_count",
    "expense_count",
)


async def _create_and_login(client: AsyncClient, db: AsyncSession, *, email: str) -> str:
    password = "StrongPassword123!"
    await AuthService(db, get_settings()).create_admin_user(
        name="User", email=email, password=password, province_code="AR-C"
    )
    client.cookies.clear()
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    csrf = resp.cookies.get("csrf_token")
    assert csrf is not None
    return csrf


async def _post(
    client: AsyncClient, csrf: str, path: str, body: dict[str, Any] | None = None
) -> dict[str, Any]:
    resp = await client.post(f"/api/v1{path}", headers={"X-CSRF-Token": csrf}, json=body)
    assert resp.is_success, resp.text
    return resp.json()


async def _create_card(client: AsyncClient, csrf: str) -> str:
    card = await _post(
        client, csrf, "/cards", {"name": "Visa", "closing_day": 25, "due_day": 5}
    )
    return card["id"]


def _card_expense(card_id: str, expense_date: date, **overrides: Any) -> dict[str, Any]:
    return {
        "concept": "Compra",
        "amount": "1000.00",
        "currency": "ARS",
        "payment_method": "credit_card",
        "card_id": card_id,
        "expense_date": expense_date.isoformat(),
        **overrides,
    }


def _usd_fields() -> dict[str, str]:
    return {
        "currency": "USD",
        "expense_origin": "foreign_digital_service",
        "usd_settlement": "ars_card",
        "manual_exchange_rate": "1000.0000",
    }


@contextmanager
def _count_queries(db: AsyncSession) -> Iterator[list[str]]:
    assert isinstance(db.bind, AsyncEngine)
    engine = db.bind.sync_engine
    statements: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, *_args: Any) -> None:
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield statements
    finally:
        event.remove(engine, "before_cursor_execute", record)


async def test_statement_totals_match_detail_and_isolate_users(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="totals_a@pag.ar")
    user_a = UUID((await client.get("/api/v1/auth/me")).json()["id"])
    card_id = await _create_card(client, csrf)
    day = date(2026, 12, 10)

    first = await _post(
        client, csrf, "/expenses", _card_expense(card_id, day, amount="50000.55")
    )
    await _post(
        client,
        csrf,
        "/expenses",
        _card_expense(card_id, day, amount="10000.05", entry_type="refund"),
    )
    await _post(
        client, csrf, "/expenses", _card_expense(card_id, day, amount="100.00", **_usd_fields())
    )
    await _post(
        client,
        csrf,
        "/expenses",
        _card_expense(card_id, day, amount="10.00", entry_type="refund", **_usd_fields()),
    )
    deleted = await _post(client, csrf, "/expenses", _card_expense(card_id, day))
    delete_resp = await client.delete(
        f"/api/v1/expenses/{deleted['id']}", headers={"X-CSRF-Token": csrf}
    )
    assert delete_resp.status_code == 204

    # A cancelled plan leaves cancelled expenses, and later statements without active ones
    plan = await _post(
        client,
        csrf,
        "/installment-plans",
        {
            "card_id": card_id,
            "concept": "Heladera",
            "purchase_date": day.isoformat(),
            "currency": "ARS",
            "input_mode": "total",
            "total_amount": "30000.00",
            "total_installments": 3,
            "starting_installment": 1,
            "first_statement_year": 2026,
            "first_statement_month": 12,
        },
    )
    await _post(client, csrf, f"/installment-plans/{plan['id']}/cancel")

    statements = (await client.get("/api/v1/card-statements")).json()
    assert len(statements) == 3
    for statement in statements:
        detail = (await client.get(f"/api/v1/card-statements/{statement['id']}")).json()
        assert {key: statement[key] for key in SUMMARY_FIELDS} == {
            key: detail[key] for key in SUMMARY_FIELDS
        }

    # 50000.55 - 10000.05 + (100 - 10) USD * 1000 * 1.53
    december = next(s for s in statements if s["id"] == first["statement_id"])
    assert {key: december[key] for key in SUMMARY_FIELDS} == {
        "total_ars": "177700.50",
        "total_usd_capital": "90.00",
        "pending_usd_count": 2,
        "expense_count": 4,
    }
    empty = [s for s in statements if s["id"] != december["id"]]
    assert all(s["total_ars"] == "0.00" and s["expense_count"] == 0 for s in empty)

    due = date.fromisoformat(december["due_date"])
    calendar = (
        await client.get(f"/api/v1/due-dates?year={due.year}&month={due.month}")
    ).json()
    due_item = next(
        item for item in calendar["items"] if item["id"] == f"card_due:{december['id']}"
    )
    assert due_item["amount"] == "177700.50"

    # Another user gets nothing, even when asking for these exact ids
    await _create_and_login(client, db_session, email="totals_b@pag.ar")
    user_b = UUID((await client.get("/api/v1/auth/me")).json()["id"])
    repository = ExpenseRepository(db_session)
    statement_ids = [UUID(s["id"]) for s in statements]
    assert await repository.list_for_analytics(user_id=user_b) == []
    assert await repository.sum_by_month(user_id=user_b) == []
    assert (await client.get("/api/v1/card-statements")).json() == []
    assert await repository.get_totals_by_statement(statement_ids, user_b) == {}
    assert len(await repository.get_totals_by_statement(statement_ids, user_a)) == 1


async def test_recent_expenses_keep_tags_and_charges(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="details@pag.ar")
    card_id = await _create_card(client, csrf)
    tag = await _post(client, csrf, "/tags", {"name": "Viaje", "color_token": "category-1"})
    created = [
        await _post(
            client,
            csrf,
            "/expenses",
            _card_expense(
                card_id, date(2026, 12, day), amount="10.00", tag_ids=[tag["id"]], **_usd_fields()
            ),
        )
        for day in range(1, 11)
    ]
    db_session.expunge_all()

    summary = (await client.get("/api/v1/dashboard/summary?year=2026&month=12")).json()
    recent = summary["recent_expenses"]
    assert [item["id"] for item in recent] == [item["id"] for item in reversed(created)][:8]
    assert all([t["name"] for t in item["tags"]] == ["Viaje"] for item in recent)
    assert all(len(item["charges"]) == 3 for item in recent)

    # The export still carries the tags of every expense
    export = await client.get(
        "/api/v1/reports/expenses.csv?date_from=2026-12-01&date_to=2026-12-31&view_mode=accrual"
    )
    rows = list(csv.DictReader(io.StringIO(export.content.decode("utf-8-sig")), delimiter=";"))
    assert [row["etiquetas"] for row in rows] == ["Viaje"] * 10


@pytest.mark.parametrize(
    ("path", "max_queries"),
    [
        ("/dashboard/summary?view_mode=accrual", 15),
        ("/due-dates/alerts", 6),
        ("/card-statements", 3),
        ("/statistics?view_mode=accrual", 4),
    ],
)
async def test_queries_do_not_grow_with_unpaid_statements(
    client: AsyncClient,
    db_session: AsyncSession,
    path: str,
    max_queries: int,
) -> None:
    csrf = await _create_and_login(client, db_session, email="queries@pag.ar")
    card_id = await _create_card(client, csrf)
    for months_ago in range(4):
        expense_date = today_ar() - timedelta(days=31 * months_ago)
        await _post(client, csrf, "/expenses", _card_expense(card_id, expense_date))
    assert len((await client.get("/api/v1/card-statements")).json()) == 4
    db_session.expunge_all()

    with _count_queries(db_session) as queries:
        resp = await client.get(f"/api/v1{path}")

    assert resp.status_code == 200
    assert 0 < len(queries) <= max_queries, "\n\n".join(queries)


def _usd_plan(card_id: str, tag_id: str, installments: int) -> dict[str, Any]:
    return {
        "card_id": card_id,
        "concept": "Curso",
        "purchase_date": "2026-12-10",
        "input_mode": "total",
        "total_amount": "1000.00",
        "total_installments": installments,
        "starting_installment": 1,
        "first_statement_year": 2026,
        "first_statement_month": 12,
        "tag_ids": [tag_id],
        **_usd_fields(),
    }


async def test_plan_list_queries_do_not_grow_with_plans(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf = await _create_and_login(client, db_session, email="plans@pag.ar")
    card_id = await _create_card(client, csrf)
    tag = await _post(client, csrf, "/tags", {"name": "Curso", "color_token": "category-1"})
    created = [
        await _post(client, csrf, "/installment-plans", _usd_plan(card_id, tag["id"], count))
        for count in (2, 3, 4)
    ]
    await _post(client, csrf, f"/installment-plans/{created[1]['id']}/cancel")
    db_session.expunge_all()

    with _count_queries(db_session) as queries:
        plans = (await client.get("/api/v1/installment-plans")).json()

    assert 0 < len(queries) <= 3, "\n\n".join(queries)
    for plan in plans:
        detail = (await client.get(f"/api/v1/installment-plans/{plan['id']}")).json()
        assert plan == {key: detail[key] for key in plan}
    assert [plan["cancelled_count"] for plan in plans] == [0, 3, 0]


async def test_creating_a_plan_does_not_query_per_installment(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf = await _create_and_login(client, db_session, email="long_plan@pag.ar")
    card_id = await _create_card(client, csrf)
    tag = await _post(client, csrf, "/tags", {"name": "Curso", "color_token": "category-1"})
    # The plan must reuse the statement this expense opens, and create the other ones
    existing = await _post(
        client, csrf, "/expenses", _card_expense(card_id, date(2027, 1, 10))
    )
    db_session.expunge_all()

    with _count_queries(db_session) as queries:
        plan = await _post(
            client, csrf, "/installment-plans", _usd_plan(card_id, tag["id"], 24)
        )

    assert 0 < len(queries) <= 20, "\n\n".join(queries)
    installments = plan["installments"]
    assert [item["installment_number"] for item in installments] == list(range(1, 25))
    assert len({item["statement_id"] for item in installments}) == 24
    assert installments[1]["statement_id"] == existing["statement_id"]
    assert all([tag["name"] for tag in item["tags"]] == ["Curso"] for item in installments)
    assert all(len(item["charges"]) == 3 for item in installments)


async def test_importing_a_csv_does_not_query_per_row(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf = await _create_and_login(client, db_session, email="csv_rows@pag.ar")
    await _create_card(client, csrf)
    await _post(client, csrf, "/tags", {"name": "Viaje", "color_token": "category-1"})
    # No rate on the 3rd: those rows use the last one before it
    for day, sell in ((1, "1000.0000"), (2, "1010.0000"), (4, "1040.0000")):
        await _post(
            client,
            csrf,
            "/exchange-rates",
            {
                "quote_kind": "billete",
                "buy": "900.0000",
                "sell": sell,
                "rate_date": f"2026-12-{day:02d}",
            },
        )
    header = (
        "expense_date,concept,amount,currency,payment_method,category_name,tag_names,"
        "card_name,expense_origin,usd_settlement,manual_exchange_rate,notes\n"
    )
    rows = "".join(
        f"2026-12-{1 + index % 4:02d},Compra {index},10.00,USD,credit_card,,Viaje,Visa,"
        "foreign_digital_service,ars_card,,\n"
        for index in range(40)
    )
    db_session.expunge_all()

    with _count_queries(db_session) as queries:
        resp = await client.post(
            "/api/v1/expenses/import/csv",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("gastos.csv", (header + rows).encode(), "text/csv")},
        )

    assert resp.status_code in (200, 201), resp.text
    assert resp.json()["imported_count"] == 40
    assert 0 < len(queries) <= 20, "\n\n".join(queries)
    db_session.expunge_all()
    items = (await client.get("/api/v1/expenses?page_size=100")).json()["items"]
    assert {(item["expense_date"], item["exchange_rate"]) for item in items} == {
        ("2026-12-01", "1000.0000"),
        ("2026-12-02", "1010.0000"),
        ("2026-12-03", "1010.0000"),
        ("2026-12-04", "1040.0000"),
    }
    assert all([t["name"] for t in item["tags"]] == ["Viaje"] for item in items)
    assert all(len(item["charges"]) == 3 for item in items)
    assert len({item["statement_id"] for item in items}) == 1


async def test_totals_are_added_up_in_the_database(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf = await _create_and_login(client, db_session, email="sums@pag.ar")
    user_id = UUID((await client.get("/api/v1/auth/me")).json()["id"])
    card_id = await _create_card(client, csrf)
    category = (await client.get("/api/v1/categories")).json()[0]["id"]
    for day in range(1, 11):
        refund = {"entry_type": "refund"} if day % 4 == 0 else {}
        await _post(
            client,
            csrf,
            "/expenses",
            _card_expense(
                card_id,
                date(2026, 12, day),
                amount=f"{day * 10}.33",
                category_id=category if day % 2 else None,
                **(_usd_fields() if day % 3 == 0 else {}),
                **refund,
            ),
        )
    repository = ExpenseRepository(db_session)
    rows = await repository.list_for_analytics(user_id=user_id)
    expected = sum(
        (signed_expense_value(row.total_ars, row.entry_type) for row, _ in rows), Decimal("0.00")
    )
    db_session.expunge_all()

    loaded: list[Expense] = []

    def record(expense: Expense, _context: Any) -> None:
        loaded.append(expense)

    event.listen(Expense, "load", record)
    try:
        statistics = (await client.get("/api/v1/statistics?view_mode=accrual")).json()
        assert loaded == []
        dashboard = (
            await client.get("/api/v1/dashboard/summary?year=2026&month=12&view_mode=accrual")
        ).json()
        assert len(loaded) == 8  # Only the recent expenses it shows
    finally:
        event.remove(Expense, "load", record)

    for body in (statistics, dashboard):
        assert body["totals"]["total_equivalent_ars"] == str(expected)
        assert body["totals"]["expense_count"] == 10
        assert sum(Decimal(item["total_ars"]) for item in body["by_category"]) == expected
        assert body["monthly_evolution"][-1]["total_ars"] == str(expected)
    daily = dashboard["daily_evolution"]
    assert sum(Decimal(point["total_ars"]) for point in daily) == expected
    assert [point["expense_count"] for point in daily] == [1] * 10 + [0] * 21
    assert statistics["active_days"] == 10


async def test_month_filters_use_a_date_range(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf = await _create_and_login(client, db_session, email="ranges@pag.ar")
    days = ["2024-01-31", "2024-02-01", "2024-02-29", "2024-03-01", "2024-12-31", "2025-02-28"]
    for day in days:
        await _post(
            client,
            csrf,
            "/expenses",
            {
                "concept": day,
                "amount": "10.00",
                "currency": "ARS",
                "payment_method": "debit",
                "expense_date": day,
            },
        )
        await _post(
            client,
            csrf,
            "/incomes",
            {"concept": day, "amount": "10.00", "currency": "ARS", "income_date": day},
        )

    for path, field in (("expenses", "expense_date"), ("incomes", "income_date")):
        for query, expected in (
            ("year=2024&month=2", days[1:3]),
            ("year=2024&month=12", days[4:5]),
            ("year=2024", days[:5]),
            ("month=2", [days[1], days[2], days[5]]),
        ):
            with _count_queries(db_session) as queries:
                items = (await client.get(f"/api/v1/{path}?{query}")).json()["items"]
            assert sorted(item[field] for item in items) == expected, (path, query)
            if "year" in query:
                assert not [sql for sql in queries if "EXTRACT" in sql.upper()]
