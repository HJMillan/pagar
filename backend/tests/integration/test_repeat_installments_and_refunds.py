"""Repeating expenses, and links between expenses, plans, tags, statements and refunds."""

import asyncio
from datetime import date
from typing import Any
from uuid import UUID

from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import get_settings
from app.models.card import CardStatement
from app.repositories.card_repository import CardRepository
from app.services.auth_service import AuthService
from app.services.card_statement_service import CardStatementService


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
    client: AsyncClient,
    csrf: str,
    method: str,
    path: str,
    body: dict[str, Any] | None = None,
    *,
    error: tuple[int, str] | None = None,
) -> Any:
    resp = await client.request(
        method, f"/api/v1{path}", headers={"X-CSRF-Token": csrf}, json=body
    )
    if error is not None:
        assert (resp.status_code, resp.json().get("error", {}).get("code")) == error, resp.text
        return None
    assert resp.is_success, resp.text
    return resp.json() if resp.content else None


def _ars(**overrides: Any) -> dict[str, Any]:
    return {
        "concept": "Supermercado",
        "amount": "100.00",
        "currency": "ARS",
        "payment_method": "debit",
        "expense_date": "2026-12-10",
        **overrides,
    }


def _usd(**overrides: Any) -> dict[str, Any]:
    return _ars(
        currency="USD",
        expense_origin="foreign_digital_service",
        usd_settlement="ars_card",
        manual_exchange_rate="1000",
        **overrides,
    )


async def _card(client: AsyncClient, csrf: str, name: str = "Visa") -> str:
    card = await _call(
        client, csrf, "POST", "/cards", {"name": name, "closing_day": 25, "due_day": 5}
    )
    return str(card["id"])


async def test_repeating_a_refund_keeps_it_a_refund(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf = await _login(client, db_session, email="repeat_refund@pag.ar")
    parent = await _call(client, csrf, "POST", "/expenses", _ars())
    refund = await _call(
        client,
        csrf,
        "POST",
        "/expenses",
        _ars(entry_type="refund", parent_expense_id=parent["id"], amount="10.00"),
    )

    repeated = await _call(client, csrf, "POST", f"/expenses/{refund['id']}/repeat")
    assert repeated["entry_type"] == "refund"
    assert repeated["parent_expense_id"] == parent["id"]

    # Without its original expense it is still a refund, just not linked
    await _call(client, csrf, "DELETE", f"/expenses/{parent['id']}")
    unlinked = await _call(client, csrf, "POST", f"/expenses/{refund['id']}/repeat")
    assert unlinked["entry_type"] == "refund"
    assert unlinked["parent_expense_id"] is None


async def test_repeating_does_not_add_taxes(client: AsyncClient, db_session: AsyncSession) -> None:
    csrf = await _login(client, db_session, email="repeat_taxes@pag.ar")
    untaxed = await _call(
        client, csrf, "POST", "/expenses", _usd(enabled_charge_rule_ids=[])
    )
    repeated = await _call(client, csrf, "POST", f"/expenses/{untaxed['id']}/repeat")
    assert repeated["charges"] == []
    assert repeated["total_ars"] == "100000.00"

    taxed = await _call(client, csrf, "POST", "/expenses", _usd())
    repeated = await _call(client, csrf, "POST", f"/expenses/{taxed['id']}/repeat")
    assert repeated["total_ars"] == taxed["total_ars"] == "153000.00"


async def test_repeating_with_a_deleted_card_asks_for_another(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf = await _login(client, db_session, email="repeat_card@pag.ar")
    card_id = await _card(client, csrf)
    expense = await _call(
        client, csrf, "POST", "/expenses", _ars(payment_method="credit_card", card_id=card_id)
    )
    await _call(client, csrf, "DELETE", f"/cards/{card_id}")
    await _call(
        client,
        csrf,
        "POST",
        f"/expenses/{expense['id']}/repeat",
        error=(422, "EXPENSE_CARD_REQUIRED"),
    )


async def test_an_installment_cannot_be_deleted_alone(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf = await _login(client, db_session, email="installment@pag.ar")
    plan = await _call(
        client,
        csrf,
        "POST",
        "/installment-plans",
        {
            "card_id": await _card(client, csrf),
            "concept": "Notebook",
            "purchase_date": "2026-12-10",
            "currency": "ARS",
            "input_mode": "total",
            "total_amount": "300.00",
            "total_installments": 3,
            "starting_installment": 1,
            "first_statement_year": 2026,
            "first_statement_month": 12,
        },
    )
    items = (await _call(client, csrf, "GET", "/expenses"))["items"]
    assert len(items) == 3
    await _call(
        client,
        csrf,
        "DELETE",
        f"/expenses/{items[0]['id']}",
        error=(409, "EXPENSE_PLAN_MANAGED"),
    )
    assert (await _call(client, csrf, "GET", "/expenses"))["total"] == 3

    await _call(client, csrf, "POST", f"/installment-plans/{plan['id']}/cancel")
    statuses = {e["status"] for e in (await _call(client, csrf, "GET", "/expenses"))["items"]}
    assert statuses == {"cancelled"}


async def test_an_expense_with_a_deleted_tag_can_be_edited(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf = await _login(client, db_session, email="deleted_tag@pag.ar")
    old, active, unused = [
        (await _call(client, csrf, "POST", "/tags", {"name": n, "color_token": "category-1"}))["id"]
        for n in ("Vieja", "Activa", "Sin usar")
    ]
    expense = await _call(client, csrf, "POST", "/expenses", _ars(tag_ids=[old]))
    path = f"/expenses/{expense['id']}"
    await _call(client, csrf, "DELETE", f"/tags/{old}")
    await _call(client, csrf, "DELETE", f"/tags/{unused}")

    edited = await _call(client, csrf, "PUT", path, _ars(notes="n", tag_ids=[old, active]))
    assert {tag["id"] for tag in edited["tags"]} == {old, active}

    # A deleted tag can be kept, but not added
    not_found = (404, "COMMON_NOT_FOUND")
    await _call(client, csrf, "PUT", path, _ars(tag_ids=[old, unused]), error=not_found)
    await _call(client, csrf, "POST", "/expenses", _ars(tag_ids=[old]), error=not_found)
    await _call(client, csrf, "PUT", path, _ars(tag_ids=[]))
    await _call(client, csrf, "PUT", path, _ars(tag_ids=[old]), error=not_found)

    other_csrf = await _login(client, db_session, email="other_tag@pag.ar")
    await _call(
        client, other_csrf, "POST", "/expenses", _ars(tag_ids=[active]), error=not_found
    )


async def test_an_expense_with_refunds_cannot_become_a_refund(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf = await _login(client, db_session, email="refund_chain@pag.ar")
    parent = await _call(client, csrf, "POST", "/expenses", _ars())
    refund_body = _ars(entry_type="refund", parent_expense_id=parent["id"], amount="10.00")
    refund = await _call(client, csrf, "POST", "/expenses", refund_body)

    as_refund = _ars(entry_type="refund")
    path = f"/expenses/{parent['id']}"
    await _call(client, csrf, "PUT", path, as_refund, error=(422, "EXPENSE_INVALID_REFUND"))
    await _call(client, csrf, "PUT", path, _ars(notes="sigue siendo gasto"))

    await _call(client, csrf, "DELETE", f"/expenses/{refund['id']}")
    assert (await _call(client, csrf, "PUT", path, as_refund))["entry_type"] == "refund"


async def test_a_refund_can_be_edited_after_deleting_its_original(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf = await _login(client, db_session, email="orphan_refund@pag.ar")
    parent = await _call(client, csrf, "POST", "/expenses", _ars())
    body = _ars(entry_type="refund", parent_expense_id=parent["id"], amount="10.00")
    refund = await _call(client, csrf, "POST", "/expenses", body)
    await _call(client, csrf, "DELETE", f"/expenses/{parent['id']}")

    edited = await _call(client, csrf, "PUT", f"/expenses/{refund['id']}", {**body, "notes": "n"})
    assert edited["notes"] == "n"
    await _call(client, csrf, "POST", "/expenses", body, error=(404, "COMMON_NOT_FOUND"))


async def test_simultaneous_purchases_share_a_new_statement(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf = await _login(client, db_session, email="race@pag.ar")
    card_id = UUID(await _card(client, csrf))
    user_id = UUID((await _call(client, csrf, "GET", "/auth/me"))["id"])
    engine = create_async_engine(get_settings().database_url, poolclass=NullPool)
    sessions = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)

    async def open_statement(db: AsyncSession) -> UUID:
        card = await CardRepository(db).get_by_id_for_user(card_id, user_id)
        assert card is not None
        statement = await CardStatementService(db).get_or_create_statement(
            user_id=user_id, card=card, statement_year=2027, statement_month=3
        )
        assert statement.card.id == card_id
        assert statement.due_date == date(2027, 4, 5)
        return statement.id

    try:
        async with sessions() as first, sessions() as second:
            first_id = await open_statement(first)
            # The second purchase arrives while the first one has not been saved yet
            waiting = asyncio.create_task(open_statement(second))
            await asyncio.sleep(0.3)
            await first.commit()
            assert await asyncio.wait_for(waiting, timeout=5) == first_id
            await second.commit()
    finally:
        await engine.dispose()
    count = await db_session.scalar(select(func.count()).select_from(CardStatement))
    assert count == 1
