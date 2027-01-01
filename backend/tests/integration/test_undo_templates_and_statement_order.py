"""Undoing a deletion, clearing template fields and the order of card statements."""

from typing import Any

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.services.auth_service import AuthService

ARS: dict[str, Any] = {
    "concept": "Supermercado",
    "amount": "100.00",
    "currency": "ARS",
    "payment_method": "debit",
    "expense_date": "2026-12-10",
}
USD: dict[str, Any] = {
    **ARS,
    "currency": "USD",
    "expense_origin": "foreign_digital_service",
    "usd_settlement": "ars_card",
    "manual_exchange_rate": "1000",
}


async def _login(client: AsyncClient, db: AsyncSession, *, email: str) -> dict[str, str]:
    password = "StrongPassword123!"
    await AuthService(db, get_settings()).create_admin_user(
        name="User", email=email, password=password, province_code="AR-C"
    )
    client.cookies.clear()
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    return {"X-CSRF-Token": str(resp.cookies.get("csrf_token"))}


async def _call(
    client: AsyncClient,
    headers: dict[str, str],
    method: str,
    path: str,
    body: dict[str, Any] | None = None,
    *,
    error: tuple[int, str] | None = None,
) -> Any:
    resp = await client.request(method, f"/api/v1{path}", headers=headers, json=body)
    if error is not None:
        assert (resp.status_code, resp.json().get("error", {}).get("code")) == error, resp.text
        return None
    assert resp.is_success, resp.text
    return resp.json() if resp.content else None


async def _card(client: AsyncClient, headers: dict[str, str]) -> str:
    card = await _call(
        client, headers, "POST", "/cards", {"name": "Visa", "closing_day": 25, "due_day": 5}
    )
    return str(card["id"])


async def test_restoring_a_deleted_expense_brings_back_everything(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="undo@pag.ar")
    tag = await _call(
        client, headers, "POST", "/tags", {"name": "Viaje", "color_token": "category-1"}
    )
    expense = await _call(client, headers, "POST", "/expenses", {**USD, "tag_ids": [tag["id"]]})
    path = f"/expenses/{expense['id']}"
    await _call(client, headers, "DELETE", path)
    await _call(client, headers, "GET", path, error=(404, "COMMON_NOT_FOUND"))

    restored = await _call(client, headers, "POST", f"{path}/restore")
    changed = {"updated_at"}
    assert {k: v for k, v in restored.items() if k not in changed} == {
        k: v for k, v in expense.items() if k not in changed
    }
    assert (await _call(client, headers, "GET", "/expenses"))["total"] == 1
    # Asking twice, as a double tap does, is harmless
    assert (await _call(client, headers, "POST", f"{path}/restore"))["id"] == expense["id"]

    await _call(client, headers, "DELETE", path)
    other = await _login(client, db_session, email="undo-other@pag.ar")
    await _call(client, other, "POST", f"{path}/restore", error=(404, "COMMON_NOT_FOUND"))


async def test_an_expense_is_not_restored_into_a_paid_statement(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="undo-paid@pag.ar")
    on_card = {**ARS, "payment_method": "credit_card", "card_id": await _card(client, headers)}
    expense = await _call(client, headers, "POST", "/expenses", on_card)
    path = f"/expenses/{expense['id']}"
    await _call(client, headers, "DELETE", path)
    statement = f"/card-statements/{expense['statement_id']}"
    await _call(client, headers, "POST", f"{statement}/mark-paid")

    await _call(
        client, headers, "POST", f"{path}/restore", error=(409, "EXPENSE_STATEMENT_PAID")
    )
    await _call(client, headers, "POST", f"{statement}/reopen")
    await _call(client, headers, "POST", f"{path}/restore")
    assert (await _call(client, headers, "GET", statement))["total_ars"] == "100.00"


async def test_a_recurring_expense_registered_again_is_not_duplicated(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="undo-recurring@pag.ar")
    schedule = {
        "kind": "recurring",
        "concept": "Internet",
        "amount": "100.00",
        "currency": "ARS",
        "payment_method": "debit",
        "frequency": "monthly",
        "interval_count": 1,
        "start_date": "2026-12-10",
        "next_due_date": "2026-12-10",
    }
    recurring = await _call(client, headers, "POST", "/recurring-expenses", schedule)
    path = f"/recurring-expenses/{recurring['id']}"
    first = (await _call(client, headers, "POST", f"{path}/generate", {}))["expense"]
    await _call(client, headers, "DELETE", f"/expenses/{first['id']}")
    await _call(client, headers, "PUT", path, schedule)
    await _call(client, headers, "POST", f"{path}/generate", {})

    await _call(
        client,
        headers,
        "POST",
        f"/expenses/{first['id']}/restore",
        error=(409, "COMMON_CONFLICT"),
    )
    assert (await _call(client, headers, "GET", "/expenses"))["total"] == 1


async def test_template_fields_can_be_cleared(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="templates@pag.ar")
    categories = await _call(client, headers, "GET", "/categories")
    full = {
        "name": "Spotify",
        "concept": "Spotify Premium",
        "amount": "5.99",
        "currency": "USD",
        "payment_method": "credit_card",
        "card_id": await _card(client, headers),
        "category_id": categories[0]["id"],
        "expense_origin": "foreign_digital_service",
        "usd_settlement": "ars_card",
        "notes": "Plan familiar",
    }
    template = await _call(client, headers, "POST", "/expense-templates", full)
    path = f"/expense-templates/{template['id']}"

    # What is not sent stays as it was
    renamed = await _call(client, headers, "PUT", path, {"name": "Música"})
    assert renamed["name"] == "Música"
    for field in ("amount", "card_id", "category_id", "expense_origin", "notes"):
        assert renamed[field] == full[field], field

    cleared = dict.fromkeys(("amount", "card_id", "category_id", "notes"))
    saved = await _call(client, headers, "PUT", path, cleared)
    assert {field: saved[field] for field in cleared} == cleared
    assert saved["concept"] == full["concept"]

    # In pesos the USD fields make no sense
    pesos = await _call(client, headers, "PUT", path, {"currency": "ARS"})
    assert (pesos["expense_origin"], pesos["usd_settlement"]) == (None, None)


async def test_statements_to_pay_come_first_and_the_next_one_leads(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="statement-order@pag.ar")
    card_id = await _card(client, headers)
    statements: dict[int, str] = {}
    for month in (9, 10, 11, 12):
        expense = await _call(
            client,
            headers,
            "POST",
            "/expenses",
            {
                **ARS,
                "payment_method": "credit_card",
                "card_id": card_id,
                "expense_date": f"2026-{month:02}-10",
            },
        )
        statements[month] = expense["statement_id"]
    for month in (9, 10):
        await _call(client, headers, "POST", f"/card-statements/{statements[month]}/mark-paid")

    listed = await _call(client, headers, "GET", "/card-statements")
    assert [item["statement_month"] for item in listed] == [11, 12, 10, 9]
