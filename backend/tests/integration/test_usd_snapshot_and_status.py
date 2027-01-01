"""Editing, paying and reopening must keep the saved rate, taxes and status of USD expenses."""

from typing import Any
from uuid import UUID

from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.expense import Expense
from app.services.auth_service import AuthService

SNAPSHOT_FIELDS = (
    "exchange_rate",
    "rate_source",
    "rate_date",
    "base_amount_ars",
    "charges_ars",
    "total_ars",
    "charges",
    "status",
    "statement_id",
)


async def _login(client: AsyncClient, db: AsyncSession, *, email: str) -> str:
    password = "StrongPassword123!"
    await AuthService(db, get_settings()).create_admin_user(
        name="User", email=email, password=password, province_code="AR-C"
    )
    client.cookies.clear()
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    csrf = resp.cookies.get("csrf_token")
    assert csrf is not None
    return csrf


async def _call(
    client: AsyncClient, csrf: str, method: str, path: str, body: dict[str, Any] | None = None
) -> Any:
    resp = await client.request(
        method, f"/api/v1{path}", headers={"X-CSRF-Token": csrf}, json=body
    )
    assert resp.is_success, resp.text
    return resp.json() if resp.content else None


async def _setup(client: AsyncClient, db: AsyncSession, *, email: str) -> tuple[str, str]:
    """Return (csrf, card_id) with a BNA rate of 1500 available since January."""
    csrf = await _login(client, db, email=email)
    await _call(
        client,
        csrf,
        "POST",
        "/exchange-rates",
        {"quote_kind": "billete", "buy": "1400", "sell": "1500", "rate_date": "2026-01-05"},
    )
    card = await _call(
        client, csrf, "POST", "/cards", {"name": "Visa", "closing_day": 25, "due_day": 5}
    )
    return csrf, card["id"]


def _usd(card_id: str | None, **overrides: Any) -> dict[str, Any]:
    return {
        "concept": "Streaming",
        "amount": "10.00",
        "currency": "USD",
        "payment_method": "credit_card" if card_id else "debit",
        "card_id": card_id,
        "expense_origin": "foreign_digital_service",
        "usd_settlement": "ars_card",
        "expense_date": "2026-12-10",
        **overrides,
    }


def _ars(**overrides: Any) -> dict[str, Any]:
    return {
        "concept": "Supermercado",
        "amount": "100.00",
        "currency": "ARS",
        "payment_method": "debit",
        "expense_date": "2026-12-10",
        **overrides,
    }


def _rule_ids(expense: dict[str, Any]) -> list[str]:
    return [c["charge_rule_id"] for c in expense["charges"] if c["charge_rule_id"]]


def _snapshot(expense: dict[str, Any]) -> dict[str, Any]:
    return {key: expense[key] for key in SNAPSHOT_FIELDS}


def _to_preview(body: dict[str, Any], expense_id: str) -> dict[str, Any]:
    return {k: v for k, v in body.items() if k not in ("concept", "notes")} | {
        "expense_id": expense_id
    }


async def _confirmed_usd(
    client: AsyncClient, csrf: str, card_id: str, rate: str = "2000"
) -> dict[str, Any]:
    expense = await _call(client, csrf, "POST", "/expenses", _usd(card_id))
    await _call(
        client,
        csrf,
        "POST",
        f"/card-statements/{expense['statement_id']}/confirm",
        {"official_exchange_rate": rate},
    )
    return await _call(client, csrf, "GET", f"/expenses/{expense['id']}")


async def test_edit_updates_status_when_currency_and_payment_change(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf, card_id = await _setup(client, db_session, email="status@pag.ar")

    usd = await _call(client, csrf, "POST", "/expenses", _usd(card_id))
    assert usd["status"] == "pending_confirmation"
    to_ars = await _call(client, csrf, "PUT", f"/expenses/{usd['id']}", _ars())
    assert to_ars["status"] == "confirmed"
    assert to_ars["charges"] == []

    ars = await _call(client, csrf, "POST", "/expenses", _ars())
    to_usd = await _call(client, csrf, "PUT", f"/expenses/{ars['id']}", _usd(card_id))
    assert to_usd["status"] == "pending_confirmation"

    # So confirming the statement reaches it
    detail = await _call(
        client,
        csrf,
        "POST",
        f"/card-statements/{to_usd['statement_id']}/confirm",
        {"official_exchange_rate": "2000"},
    )
    assert detail["expenses"][0]["exchange_rate"] == "2000.0000"
    assert detail["expenses"][0]["status"] == "confirmed"


async def test_editing_text_keeps_the_official_rate_and_taxes(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf, card_id = await _setup(client, db_session, email="official@pag.ar")
    saved = await _confirmed_usd(client, csrf, card_id)
    assert saved["rate_source"] == "statement_official"

    # Neither a changed tax rule nor a new closing day may touch what was saved
    await _call(
        client, csrf, "PUT", f"/charge-rules/{_rule_ids(saved)[0]}", {"percentage": "1.00"}
    )
    await _call(client, csrf, "PUT", f"/cards/{card_id}", {"closing_day": 5, "due_day": 15})

    for enabled in (None, _rule_ids(saved)):
        body = _usd(card_id, notes="solo la nota", enabled_charge_rule_ids=enabled)
        edited = await _call(client, csrf, "PUT", f"/expenses/{saved['id']}", body)
        assert edited["notes"] == "solo la nota"
        assert _snapshot(edited) == _snapshot(saved)


async def test_editing_the_amount_uses_the_saved_rate_and_percentages(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf, card_id = await _setup(client, db_session, email="amount@pag.ar")
    saved = await _confirmed_usd(client, csrf, card_id)
    await _call(
        client, csrf, "PUT", f"/charge-rules/{_rule_ids(saved)[0]}", {"percentage": "1.00"}
    )

    body = _usd(card_id, amount="20.00", enabled_charge_rule_ids=_rule_ids(saved))
    preview = await _call(
        client, csrf, "POST", "/expenses/preview", _to_preview(body, saved["id"])
    )
    edited = await _call(client, csrf, "PUT", f"/expenses/{saved['id']}", body)

    # 20 USD * 2000 * 1.53
    assert edited["total_ars"] == preview["total_ars"] == "61200.00"
    assert edited["exchange_rate"] == preview["exchange_rate"] == "2000.0000"
    assert edited["rate_source"] == "statement_official"
    assert edited["status"] == "confirmed"

    # Turning one tax off keeps the saved percentage of the others
    by_id = {c["charge_rule_id"]: c for c in edited["charges"]}
    removed, *kept = _rule_ids(edited)
    one_less = await _call(
        client,
        csrf,
        "PUT",
        f"/expenses/{saved['id']}",
        {**body, "enabled_charge_rule_ids": kept},
    )
    assert {c["charge_rule_id"]: c["percentage"] for c in one_less["charges"]} == {
        rule_id: by_id[rule_id]["percentage"] for rule_id in by_id if rule_id != removed
    }


async def test_changes_that_affect_the_rate_ask_for_a_new_confirmation(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf, card_id = await _setup(client, db_session, email="requote@pag.ar")
    other = await _call(
        client, csrf, "POST", "/cards", {"name": "Master", "closing_day": 20, "due_day": 1}
    )
    changes: list[dict[str, Any]] = [
        {"expense_date": "2026-12-11"},
        {"usd_settlement": "own_usd"},
        {"expense_origin": "exempt"},
        {"card_id": other["id"]},
        {"manual_exchange_rate": "1800"},
    ]
    for change in changes:
        saved = await _confirmed_usd(client, csrf, card_id)
        body = {**_usd(card_id), **change}
        preview = await _call(
            client, csrf, "POST", "/expenses/preview", _to_preview(body, saved["id"])
        )
        edited = await _call(client, csrf, "PUT", f"/expenses/{saved['id']}", body)
        expected = "1800.0000" if "manual_exchange_rate" in change else "1500.0000"
        assert edited["exchange_rate"] == preview["exchange_rate"] == expected, change
        assert edited["total_ars"] == preview["total_ars"], change
        assert edited["status"] == "pending_confirmation", change


async def test_manual_rate_is_kept_until_it_is_cleared(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf, _ = await _setup(client, db_session, email="manual@pag.ar")
    saved = await _call(
        client, csrf, "POST", "/expenses", _usd(None, manual_exchange_rate="1234.5")
    )
    same = await _call(
        client,
        csrf,
        "PUT",
        f"/expenses/{saved['id']}",
        _usd(None, notes="x", manual_exchange_rate="1234.50"),
    )
    assert _snapshot(same) == _snapshot(saved)

    cleared = await _call(client, csrf, "PUT", f"/expenses/{saved['id']}", _usd(None))
    assert cleared["exchange_rate"] == "1500.0000"
    assert cleared["is_manual_rate"] is False


async def test_preview_of_another_users_expense_is_not_found(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf, card_id = await _setup(client, db_session, email="owner@pag.ar")
    saved = await _confirmed_usd(client, csrf, card_id)
    other_csrf = await _login(client, db_session, email="intruder@pag.ar")
    resp = await client.post(
        "/api/v1/expenses/preview",
        headers={"X-CSRF-Token": other_csrf},
        json=_to_preview(_usd(None), saved["id"]),
    )
    assert resp.status_code == 404


async def test_deleted_rule_keeps_its_saved_tax(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf, card_id = await _setup(client, db_session, email="deleted_rule@pag.ar")
    saved = await _call(client, csrf, "POST", "/expenses", _usd(card_id))
    await _call(client, csrf, "DELETE", f"/charge-rules/{_rule_ids(saved)[0]}")

    edited = await _call(client, csrf, "PUT", f"/expenses/{saved['id']}", _usd(card_id, notes="n"))
    assert edited["total_ars"] == saved["total_ars"]

    detail = await _call(
        client,
        csrf,
        "POST",
        f"/card-statements/{saved['statement_id']}/confirm",
        {"official_exchange_rate": "2000"},
    )
    # 10 USD * 2000 * 1.53
    assert detail["expenses"][0]["total_ars"] == "30600.00"
    assert len(detail["expenses"][0]["charges"]) == len(saved["charges"])


async def test_single_confirmation_respects_disabled_taxes(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf, card_id = await _setup(client, db_session, email="single@pag.ar")
    saved = await _call(
        client, csrf, "POST", "/expenses", _usd(card_id, enabled_charge_rule_ids=[])
    )
    base = f"/card-statements/{saved['statement_id']}/expenses/{saved['id']}/confirm"

    # The screen always sends the settlement, also when it did not change
    same = await _call(
        client,
        csrf,
        "POST",
        base,
        {"official_exchange_rate": "2000", "usd_settlement": "ars_card"},
    )
    assert same["expenses"][0]["total_ars"] == "20000.00"

    changed = await _call(
        client,
        csrf,
        "POST",
        base,
        {"official_exchange_rate": "2000", "usd_settlement": "own_usd"},
    )
    assert changed["expenses"][0]["charges"] != []


async def test_reopening_returns_unconfirmed_usd_to_pending(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf, card_id = await _setup(client, db_session, email="reopen@pag.ar")
    official = await _confirmed_usd(client, csrf, card_id)
    pending = await _call(client, csrf, "POST", "/expenses", _usd(card_id))
    await _call(
        client, csrf, "POST", "/expenses", _ars(payment_method="credit_card", card_id=card_id)
    )
    path = f"/card-statements/{official['statement_id']}"

    paid = await _call(client, csrf, "POST", f"{path}/mark-paid")
    assert {exp["status"] for exp in paid["expenses"]} == {"paid"}

    reopened = await _call(client, csrf, "POST", f"{path}/reopen")
    assert reopened["status"] == "closed"
    assert reopened["pending_usd_count"] == 1
    statuses = {exp["id"]: exp["status"] for exp in reopened["expenses"]}
    assert statuses.pop(pending["id"]) == "pending_confirmation"
    assert set(statuses.values()) == {"confirmed"}

    confirmed = await _call(
        client, csrf, "POST", f"{path}/confirm", {"official_exchange_rate": "1900"}
    )
    rates = {exp["id"]: exp["exchange_rate"] for exp in confirmed["expenses"]}
    assert rates[pending["id"]] == "1900.0000"
    assert rates[official["id"]] == "2000.0000"


async def test_editing_repairs_an_expense_left_pending_by_mistake(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf, _ = await _setup(client, db_session, email="repair@pag.ar")
    for body in (_usd(None), _ars()):
        saved = await _call(client, csrf, "POST", "/expenses", body)
        await db_session.execute(
            update(Expense)
            .where(Expense.id == UUID(saved["id"]))
            .values(status="pending_confirmation")
        )
        await db_session.commit()
        edited = await _call(client, csrf, "PUT", f"/expenses/{saved['id']}", body)
        assert edited["status"] == "confirmed"
        assert edited["total_ars"] == saved["total_ars"]
