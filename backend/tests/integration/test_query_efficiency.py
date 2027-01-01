"""Bulk totals must match the loaded expenses, and queries must not grow with the data."""

import csv
import io
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date, timedelta
from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import get_settings
from app.core.money import today_ar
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
    expense_ids = [UUID(first["id"])]
    assert (await client.get("/api/v1/card-statements")).json() == []
    assert await repository.get_totals_by_statement(statement_ids, user_b) == {}
    assert await repository.get_with_details(expense_ids, user_b) == {}
    assert len(await repository.get_totals_by_statement(statement_ids, user_a)) == 1
    assert list(await repository.get_with_details(expense_ids, user_a)) == expense_ids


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
    rows = list(csv.DictReader(io.StringIO(export.content.decode("utf-8-sig"))))
    assert [row["etiquetas"] for row in rows] == ["Viaje"] * 10


@pytest.mark.parametrize(
    ("path", "max_queries"),
    [
        ("/dashboard/summary?view_mode=accrual", 12),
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
