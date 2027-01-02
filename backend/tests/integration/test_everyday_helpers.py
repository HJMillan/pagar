"""What is left this month, suggestions while typing, statement of a purchase and price changes."""

from datetime import date
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.services.auth_service import AuthService

TODAY = date(2027, 1, 10)
EXPENSE: dict[str, Any] = {
    "concept": "Supermercado",
    "amount": "100.00",
    "currency": "ARS",
    "payment_method": "debit",
    "expense_date": "2027-01-03",
}
RULE: dict[str, Any] = {
    "concept": "Alquiler",
    "amount": "200000.00",
    "payment_method": "debit",
    "start_date": "2026-01-01",
    "next_due_date": "2027-01-15",
}
CARD = {"name": "Visa", "closing_day": 20, "due_day": 5}


async def _login(client: AsyncClient, db: AsyncSession, *, email: str) -> dict[str, str]:
    password = "StrongPassword123!"
    await AuthService(db, get_settings()).create_admin_user(
        name="User", email=email, password=password, province_code="AR-C"
    )
    client.cookies.clear()
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    return {"X-CSRF-Token": str(resp.cookies.get("csrf_token"))}


async def _post(client: AsyncClient, headers: dict[str, str], path: str, body: Any) -> Any:
    resp = await client.post(f"/api/v1{path}", headers=headers, json=body)
    assert resp.status_code in (200, 201), resp.text
    return resp.json()


async def _remaining(client: AsyncClient, month: int = 1, year: int = 2027) -> Any:
    params = {"year": year, "month": month}
    resp = await client.get("/api/v1/dashboard/summary", params=params)
    assert resp.status_code == 200, resp.text
    return resp.json()["month_remaining"]


async def test_month_remaining_takes_away_only_what_is_paid_this_month(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.services.analytics_service.today_ar", lambda: TODAY)
    other = await _login(client, db_session, email="remaining-other@pag.ar")
    await _post(client, other, "/expenses", EXPENSE)
    headers = await _login(client, db_session, email="remaining@pag.ar")
    card = await _post(client, headers, "/cards", CARD)
    on_card = {"payment_method": "credit_card", "card_id": card["id"]}

    income = {"concept": "Sueldo", "source_type": "salary", "currency": "ARS"}
    for day, amount in (("2027-01-05", "1000000.00"), ("2026-12-05", "7.00")):
        body = {**income, "income_date": day, "amount": amount}
        await _post(client, headers, "/incomes", body)
    for changes in (
        {"amount": "100000.00"},
        {"amount": "10000.00", "entry_type": "refund", "payment_method": "cash"},
        {"amount": "7.00", "expense_date": "2026-12-31"},
        # Its statement is due on January 5th
        {"amount": "50000.00", "expense_date": "2026-12-10", **on_card},
        # Its statement is due in February
        {"amount": "7.00", "expense_date": "2027-01-08", **on_card},
    ):
        await _post(client, headers, "/expenses", {**EXPENSE, **changes})
    deleted = await _post(client, headers, "/expenses", EXPENSE)
    await client.delete(f"/api/v1/expenses/{deleted['id']}", headers=headers)

    rent = await _post(client, headers, "/recurring-expenses", RULE)
    for changes in (
        # January 12th, 19th and 26th
        {"amount": "1000.00", "frequency": "weekly", "next_due_date": "2027-01-12"},
        # December's goes to the statement due in January, and January's to February's
        {"amount": "5000.00", "next_due_date": "2026-12-18", **on_card},
        {"amount": "7.00", "active": False},
        {"amount": "7.00", "next_due_date": "2027-02-01"},
    ):
        await _post(client, headers, "/recurring-expenses", {**RULE, **changes})

    expected = {
        "income_ars": "1000000.00",
        "paid_without_card_ars": "90000.00",
        "card_statements_ars": "50000.00",
        "pending_recurring_ars": "208000.00",
        "remaining_ars": "652000.00",
        "recurring_without_rate_count": 0,
    }
    assert await _remaining(client) == expected
    assert await _remaining(client, month=12, year=2026) is None

    # Registering a pending expense moves it, and what is left stays the same
    await _post(client, headers, f"/recurring-expenses/{rent['id']}/generate", {})
    assert await _remaining(client) == {
        **expected,
        "paid_without_card_ars": "290000.00",
        "pending_recurring_ars": "8000.00",
    }


async def test_month_remaining_values_usd_recurring_expenses_with_the_stored_rate(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.services.analytics_service.today_ar", lambda: TODAY)
    headers = await _login(client, db_session, email="remaining-usd@pag.ar")
    usd = {
        "amount": "10.00",
        "currency": "USD",
        "expense_origin": "foreign_digital_service",
        "usd_settlement": "ars_card",
    }
    await _post(client, headers, "/recurring-expenses", {**RULE, **usd})
    without_rate = await _remaining(client)
    assert without_rate["recurring_without_rate_count"] == 1
    assert without_rate["pending_recurring_ars"] == "0.00"

    rate = {"rate_date": "2027-01-08", "quote_kind": "billete", "buy": "900", "sell": "1000"}
    await _post(client, headers, "/exchange-rates", rate)
    preview = await _post(
        client,
        headers,
        "/expenses/preview",
        {**EXPENSE, **usd, "expense_date": "2027-01-15"},
    )
    with_rate = await _remaining(client)
    assert with_rate["recurring_without_rate_count"] == 0
    assert with_rate["pending_recurring_ars"] == preview["total_ars"]
    assert with_rate["remaining_ars"] == f"-{preview['total_ars']}"


async def test_month_remaining_ignores_a_statement_in_favor(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.services.analytics_service.today_ar", lambda: TODAY)
    headers = await _login(client, db_session, email="remaining-favor@pag.ar")
    card = await _post(client, headers, "/cards", CARD)
    refund = {"entry_type": "refund", "payment_method": "credit_card", "card_id": card["id"]}
    await _post(client, headers, "/expenses", {**EXPENSE, **refund, "expense_date": "2026-12-10"})
    assert (await _remaining(client))["card_statements_ars"] == "0.00"


async def test_suggestion_copies_the_last_expense_with_the_same_concept(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    other = await _login(client, db_session, email="suggest-other@pag.ar")
    await _post(client, other, "/expenses", {**EXPENSE, "concept": "Ajeno"})
    headers = await _login(client, db_session, email="suggest@pag.ar")
    card = await _post(client, headers, "/cards", CARD)
    first, second = (await client.get("/api/v1/categories")).json()[:2]
    for changes in (
        {"category_id": first["id"], "expense_date": "2027-01-02"},
        {
            "concept": "SUPERMERCADO Ñandú",
            "category_id": second["id"],
            "payment_method": "credit_card",
            "card_id": card["id"],
        },
        {"concept": "Supermercado ñandú", "expense_date": "2026-12-01"},
        {"concept": "Supermercado ñandú", "expense_date": "2027-01-09", "entry_type": "refund"},
    ):
        await _post(client, headers, "/expenses", {**EXPENSE, **changes})

    async def suggest(concept: str) -> Any:
        resp = await client.get("/api/v1/expenses/suggestion", params={"concept": concept})
        assert resp.status_code == 200, resp.text
        return resp.json()

    assert await suggest("supermercado") == {
        "category_id": first["id"],
        "payment_method": "debit",
        "card_id": None,
    }
    assert await suggest(" supermercado ñandú ") == {
        "category_id": second["id"],
        "payment_method": "credit_card",
        "card_id": card["id"],
    }
    assert await suggest("Super") is None
    assert await suggest("Super%") is None
    assert await suggest("Ajeno") is None

    # What was deleted since is not proposed
    await client.delete(f"/api/v1/categories/{second['id']}", headers=headers)
    await client.delete(f"/api/v1/cards/{card['id']}", headers=headers)
    assert await suggest("Supermercado Ñandú") == {
        "category_id": None,
        "payment_method": "credit_card",
        "card_id": None,
    }


async def test_statement_for_date_matches_where_the_expense_goes(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="statement-date@pag.ar")
    card = await _post(client, headers, "/cards", CARD)
    url = f"/api/v1/cards/{card['id']}/statement-for-date"

    async def ask(day: str) -> Any:
        resp = await client.get(url, params={"expense_date": day})
        assert resp.status_code == 200, resp.text
        return resp.json()

    january = {
        "statement_year": 2027,
        "statement_month": 1,
        "closing_date": "2027-01-20",
        "due_date": "2027-02-05",
        "status": "open",
    }
    assert await ask("2027-01-20") == january
    assert (await ask("2027-01-21"))["due_date"] == "2027-03-05"
    # Asking does not create the statement
    assert (await client.get("/api/v1/card-statements")).json() == []

    body = {**EXPENSE, "payment_method": "credit_card", "card_id": card["id"]}
    expense = await _post(client, headers, "/expenses", body)
    statement = f"/card-statements/{expense['statement_id']}"
    await _post(client, headers, f"{statement}/mark-paid", {})
    assert await ask("2027-01-20") == {**january, "status": "paid"}

    await _login(client, db_session, email="statement-date-other@pag.ar")
    resp = await client.get(url, params={"expense_date": "2027-01-20"})
    assert resp.status_code == 404


async def test_recurring_tells_when_the_last_cycle_changed_price(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="price-change@pag.ar")
    rule = await _post(client, headers, "/recurring-expenses", {**RULE, "amount": "3000.00"})
    assert rule["price_change"] is None

    async def generate(amount: str) -> Any:
        url = f"/recurring-expenses/{rule['id']}/generate"
        return (await _post(client, headers, url, {"amount": amount}))["recurring"]["price_change"]

    assert await generate("3000.00") is None
    rise = {
        "previous_amount": "3000.00",
        "current_amount": "3500.00",
        "change_percentage": "16.67",
        "due_date": "2027-02-15",
    }
    assert await generate("3500.00") == rise
    listed = (await client.get("/api/v1/recurring-expenses")).json()
    assert [item["price_change"] for item in listed] == [rise]
    assert await generate("3500.00") is None
    assert (await generate("1750.00"))["change_percentage"] == "-50.00"
