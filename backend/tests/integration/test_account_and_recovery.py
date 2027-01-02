import json
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import set_clock_provider
from app.core.config import get_settings
from app.core.database import Base
from app.core.security import CSRF_COOKIE_NAME, CSRF_HEADER_NAME
from app.integrations.email_sender import EmailSendError, SmtpEmailSender
from app.main import app
from app.models.user import User
from app.repositories.account_repository import _owned_by
from app.services import account_service
from app.services.auth_service import AuthService

API = "/api/v1/auth"
PASSWORD = "Password123!"
NEW_PASSWORD = "Otra-clave-456"


@pytest.fixture
def inbox(monkeypatch) -> Iterator[list[dict[str, str]]]:
    """Turn email on and keep what would be sent."""
    settings = get_settings()
    monkeypatch.setattr(settings, "smtp_host", "smtp.example.com")
    monkeypatch.setattr(settings, "email_from", "no-responder@pag.ar")
    monkeypatch.setattr(account_service, "PASSWORD_RESET_MIN_SECONDS", 0)
    messages: list[dict[str, str]] = []

    async def keep(_self, **message: str) -> None:
        messages.append(message)

    monkeypatch.setattr(SmtpEmailSender, "send", keep)
    yield messages


def _new_client() -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver")


async def _create_user(db: AsyncSession, email: str, *, role: str = "user") -> User:
    user = await AuthService(db, get_settings()).create_admin_user(
        name="Ana", email=email, password=PASSWORD
    )
    user.role = role
    await db.commit()
    return user


async def _login(client: AsyncClient, email: str, password: str = PASSWORD) -> Response:
    return await client.post(f"{API}/login", json={"email": email, "password": password})


def _headers(client: AsyncClient) -> dict[str, str]:
    return {CSRF_HEADER_NAME: client.cookies.get(CSRF_COOKIE_NAME) or ""}


def _token_in(message: dict[str, str], path: str) -> str:
    link = next(line for line in message["body"].splitlines() if line.startswith("http"))
    base, token = link.split("#token=")
    assert base == f"{get_settings().frontend_origin}{path}"
    return token


async def _confirm(client: AsyncClient, token: str, password: str = NEW_PASSWORD) -> Response:
    return await client.post(
        f"{API}/password-reset/confirm", json={"token": token, "new_password": password}
    )


async def test_password_reset_works_once_and_closes_every_session(
    client: AsyncClient, db_session: AsyncSession, inbox
) -> None:
    await _create_user(db_session, "ana@pag.ar")
    await _login(client, "ana@pag.ar")

    async with _new_client() as other:
        asked = await other.post(f"{API}/password-reset", json={"email": " ANA@pag.ar "})
        assert asked.status_code == 200
        [message] = inbox
        assert message["to"] == "ana@pag.ar"
        token = _token_in(message, "/reset-password")

        assert (await _confirm(other, token)).status_code == 200
        assert (await _login(other, "ana@pag.ar")).status_code == 401
        assert (await _login(other, "ana@pag.ar", NEW_PASSWORD)).status_code == 200
        # The link reached that inbox, so the address is theirs
        assert (await other.get(f"{API}/me")).json()["email_verified"] is True

        again = await _confirm(other, token, "Tercera-clave-789")
        assert again.status_code == 400
        assert again.json()["error"]["code"] == "AUTH_INVALID_LINK"

        # It also signs out the browser that changes it
        await other.post(f"{API}/password-reset", json={"email": "ana@pag.ar"})
        await _confirm(other, _token_in(inbox[1], "/reset-password"), "Tercera-clave-789")
        assert (await other.get(f"{API}/me")).status_code == 401

    refreshed = await client.post(f"{API}/refresh", headers=_headers(client))
    assert refreshed.status_code == 401


async def test_password_reset_says_the_same_without_an_account(
    client: AsyncClient, db_session: AsyncSession, inbox
) -> None:
    await _create_user(db_session, "ana@pag.ar")
    known = await client.post(f"{API}/password-reset", json={"email": "ana@pag.ar"})
    unknown = await client.post(f"{API}/password-reset", json={"email": "nadie@pag.ar"})
    assert known.status_code == unknown.status_code == 200
    assert known.json() == unknown.json()
    assert [message["to"] for message in inbox] == ["ana@pag.ar"]


async def test_password_reset_answers_the_same_when_sending_fails(
    client: AsyncClient, db_session: AsyncSession, inbox, monkeypatch
) -> None:
    await _create_user(db_session, "ana@pag.ar")

    async def fail(_self, **_message: str) -> None:
        raise EmailSendError("SMTPServerDisconnected")

    monkeypatch.setattr(SmtpEmailSender, "send", fail)
    response = await client.post(f"{API}/password-reset", json={"email": "ana@pag.ar"})
    assert response.status_code == 200


async def test_password_reset_takes_a_minimum_time(
    client: AsyncClient, db_session: AsyncSession, inbox, monkeypatch
) -> None:
    """Without it, a fast answer would tell that the email has no account."""
    waited: list[float] = []

    async def sleep(seconds: float) -> None:
        waited.append(seconds)

    monkeypatch.setattr(account_service, "PASSWORD_RESET_MIN_SECONDS", 2.5)
    monkeypatch.setattr(account_service.asyncio, "sleep", sleep)
    await client.post(f"{API}/password-reset", json={"email": "nadie@pag.ar"})
    assert 2.5 in waited


async def test_nobody_can_fill_an_inbox(
    client: AsyncClient, db_session: AsyncSession, inbox
) -> None:
    await _create_user(db_session, "ana@pag.ar")
    for _ in range(5):
        response = await client.post(f"{API}/password-reset", json={"email": "ana@pag.ar"})
        assert response.status_code == 200
    assert len(inbox) == get_settings().rate_limit_account_email_max


async def test_links_expire_and_serve_only_their_purpose(
    client: AsyncClient, db_session: AsyncSession, inbox
) -> None:
    await _create_user(db_session, "ana@pag.ar")
    await _login(client, "ana@pag.ar")
    await client.post(f"{API}/email-verification", headers=_headers(client))
    await client.post(f"{API}/password-reset", json={"email": "ana@pag.ar"})
    verification = _token_in(inbox[0], "/verify-email")
    reset = _token_in(inbox[1], "/reset-password")
    access = client.cookies["access_token"]

    for token in (verification, access, "basura"):
        assert (await _confirm(client, token)).json()["error"]["code"] == "AUTH_INVALID_LINK"
    async with _new_client() as other:
        for token in (verification, reset):
            used = await other.get(f"{API}/me", headers={"Authorization": f"Bearer {token}"})
            assert used.status_code == 401

    # Another password also cancels the link
    changed = await client.put(
        f"{API}/password",
        json={"current_password": PASSWORD, "new_password": NEW_PASSWORD},
        headers=_headers(client),
    )
    assert changed.status_code == 200
    assert (await _confirm(client, reset)).status_code == 400


async def test_an_old_link_is_rejected(
    client: AsyncClient, db_session: AsyncSession, inbox
) -> None:
    await _create_user(db_session, "ana@pag.ar")
    set_clock_provider(lambda: datetime.now(UTC) - timedelta(minutes=61))
    await client.post(f"{API}/password-reset", json={"email": "ana@pag.ar"})
    set_clock_provider(lambda: datetime.now(UTC))
    response = await _confirm(client, _token_in(inbox[0], "/reset-password"))
    assert response.json()["error"]["code"] == "AUTH_INVALID_LINK"


async def test_resetting_ends_the_wait_after_failed_attempts(
    client: AsyncClient, db_session: AsyncSession, inbox
) -> None:
    await _create_user(db_session, "ana@pag.ar")
    for _ in range(6):
        await _login(client, "ana@pag.ar", "mal")
    assert (await _login(client, "ana@pag.ar")).status_code == 429
    await client.post(f"{API}/password-reset", json={"email": "ana@pag.ar"})
    await _confirm(client, _token_in(inbox[0], "/reset-password"))
    assert (await _login(client, "ana@pag.ar", NEW_PASSWORD)).status_code == 200


async def test_registering_sends_the_verification_and_a_failure_does_not_stop_it(
    client: AsyncClient, db_session: AsyncSession, inbox, monkeypatch
) -> None:
    monkeypatch.setattr(get_settings(), "allow_public_registration", True)
    account = {"name": "https://spam.example", "password": PASSWORD, "province_code": "AR-C"}
    created = await client.post(f"{API}/register", json={**account, "email": "ana@pag.ar"})
    assert created.json()["email_verified"] is False
    [message] = inbox
    # Whoever registers chooses the name: it must not reach someone else's inbox
    assert "spam" not in message["body"] + message["subject"]

    token = _token_in(message, "/verify-email")
    for _ in range(2):
        confirmed = await client.post(f"{API}/email-verification/confirm", json={"token": token})
        assert confirmed.status_code == 200
    assert (await client.get(f"{API}/me")).json()["email_verified"] is True
    again = await client.post(f"{API}/email-verification", headers=_headers(client))
    assert again.status_code == 200
    assert len(inbox) == 1

    async def fail(_self, **_message: str) -> None:
        raise EmailSendError("TimeoutError")

    monkeypatch.setattr(SmtpEmailSender, "send", fail)
    created = await client.post(f"{API}/register", json={**account, "email": "leo@pag.ar"})
    assert created.status_code == 201
    resent = await client.post(f"{API}/email-verification", headers=_headers(client))
    assert resent.status_code == 502
    assert resent.json()["error"]["code"] == "AUTH_EMAIL_FAILED"


async def test_without_a_provider_the_rest_still_works(
    client: AsyncClient, db_session: AsyncSession, monkeypatch
) -> None:
    monkeypatch.setattr(get_settings(), "allow_public_registration", True)
    assert (await client.get(f"{API}/config")).json()["email_enabled"] is False
    created = await client.post(
        f"{API}/register",
        json={"name": "Ana", "email": "ana@pag.ar", "password": PASSWORD},
    )
    assert created.status_code == 201
    for response in (
        await client.post(f"{API}/password-reset", json={"email": "ana@pag.ar"}),
        await client.post(f"{API}/email-verification", headers=_headers(client)),
    ):
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "AUTH_EMAIL_DISABLED"


async def test_changing_the_password_keeps_only_this_session(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _create_user(db_session, "ana@pag.ar")
    await _login(client, "ana@pag.ar")
    async with _new_client() as phone:
        await _login(phone, "ana@pag.ar")
        wrong = await client.put(
            f"{API}/password",
            json={"current_password": "otra", "new_password": NEW_PASSWORD},
            headers=_headers(client),
        )
        assert wrong.status_code == 422
        assert wrong.json()["error"]["code"] == "AUTH_WRONG_PASSWORD"

        body = {"current_password": PASSWORD, "new_password": NEW_PASSWORD}
        assert (await client.put(f"{API}/password", json=body)).status_code == 403
        changed = await client.put(f"{API}/password", json=body, headers=_headers(client))
        assert changed.status_code == 200
        assert (await phone.post(f"{API}/refresh", headers=_headers(phone))).status_code == 401
    assert (await client.post(f"{API}/refresh", headers=_headers(client))).status_code == 200


async def test_guessing_the_current_password_has_a_limit(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _create_user(db_session, "ana@pag.ar")
    await _login(client, "ana@pag.ar")
    codes = [
        (
            await client.post(
                f"{API}/account/delete", json={"password": "mal"}, headers=_headers(client)
            )
        ).status_code
        for _ in range(11)
    ]
    assert codes == [422] * 10 + [429]


async def test_sessions_are_listed_and_closed_only_for_their_owner(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _create_user(db_session, "ana@pag.ar")
    await _create_user(db_session, "leo@pag.ar")
    await _login(client, "ana@pag.ar")
    async with _new_client() as phone, _new_client() as tablet, _new_client() as stranger:
        await _login(phone, "ana@pag.ar")
        await _login(tablet, "ana@pag.ar")
        await _login(stranger, "leo@pag.ar")

        sessions = (await client.get(f"{API}/sessions")).json()
        assert [session["is_current"] for session in sessions] == [True, False, False]
        [foreign] = (await stranger.get(f"{API}/sessions")).json()
        path = f"{API}/sessions/{foreign['id']}"
        assert (await client.delete(path, headers=_headers(client))).status_code == 404

        path = f"{API}/sessions/{sessions[1]['id']}"
        assert (await client.delete(path, headers=_headers(client))).status_code == 204
        assert (await client.delete(path, headers=_headers(client))).status_code == 404
        closed = await client.delete(f"{API}/sessions", headers=_headers(client))
        assert closed.json() == {"closed_count": 1}
        assert len((await client.get(f"{API}/sessions")).json()) == 1
        for device, expected in ((phone, 401), (tablet, 401), (stranger, 200)):
            renewed = await device.post(f"{API}/refresh", headers=_headers(device))
            assert renewed.status_code == expected


async def _fill_account(client: AsyncClient) -> None:
    """Use every kind of record, with the links between them that restrict deletion."""

    async def post(path: str, data: dict) -> dict:
        response = await client.post(f"/api/v1{path}", json=data, headers=_headers(client))
        assert response.status_code in (200, 201), response.text
        return response.json()

    category = (await client.get("/api/v1/categories")).json()[0]["id"]
    tag = (await post("/tags", {"name": "Viaje", "color_token": "category-1"}))["id"]
    card = (await post("/cards", {"name": "Visa", "closing_day": 20, "due_day": 5}))["id"]
    purchase = {
        "concept": "Curso",
        "amount": "100.50",
        "currency": "USD",
        "payment_method": "credit_card",
        "card_id": card,
        "category_id": category,
        "tag_ids": [tag],
        "expense_date": "2026-12-10",
        "expense_origin": "foreign_digital_service",
        "usd_settlement": "ars_card",
        "manual_exchange_rate": "1000",
    }
    expense = await post("/expenses", purchase)
    await post("/expenses", {**purchase, "concept": "Borrado"})
    await post(
        "/expenses",
        {**purchase, "amount": "10", "entry_type": "refund", "parent_expense_id": expense["id"]},
    )
    await post(
        "/installment-plans",
        {
            "card_id": card,
            "category_id": category,
            "concept": "Heladera",
            "total_amount": "90000",
            "currency": "ARS",
            "total_installments": 3,
            "purchase_date": "2026-12-01",
            "first_statement_year": 2026,
            "first_statement_month": 12,
        },
    )
    await post(
        "/expense-templates",
        {
            "name": "Café",
            "concept": "Café",
            "currency": "ARS",
            "payment_method": "cash",
            "category_id": category,
        },
    )
    await post(
        "/budgets",
        {
            "category_id": category,
            "period_year": 2026,
            "period_month": 12,
            "limit_ars": "1000",
        },
    )
    await post(
        "/incomes",
        {
            "concept": "Sueldo",
            "source_type": "salary",
            "amount": "1000",
            "currency": "ARS",
            "income_date": "2026-12-01",
        },
    )
    rule = await post(
        "/recurring-expenses",
        {
            "concept": "Luz",
            "kind": "recurring",
            "amount": "5000",
            "payment_method": "credit_card",
            "card_id": card,
            "category_id": category,
            "start_date": "2026-11-10",
        },
    )
    await post(f"/recurring-expenses/{rule['id']}/generate", {})
    await post(
        "/reminders", {"title": "Patente", "due_date": "2027-02-01", "category_id": category}
    )


async def _count_rows(db: AsyncSession, user_id: UUID) -> dict[str, int]:
    counts = {}
    for table in Base.metadata.sorted_tables:
        owned = _owned_by(table, user_id)
        if owned is not None:
            stmt = select(func.count()).select_from(table).where(owned)
            counts[table.name] = (await db.execute(stmt)).scalar_one()
    return counts


def test_every_table_belongs_to_someone_or_is_known_to_be_shared() -> None:
    """A new table without `user_id` would stay out of the download and of the deletion."""
    shared = {
        table.name
        for table in Base.metadata.sorted_tables
        if _owned_by(table, UUID(int=0)) is None
    }
    assert shared == {"exchange_rates", "login_attempts", "rate_limit_buckets"}


async def test_deleting_the_account_leaves_nothing_and_touches_nobody_else(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    ana = await _create_user(db_session, "ana@pag.ar")
    leo = await _create_user(db_session, "leo@pag.ar")
    async with _new_client() as other:
        await _login(other, "leo@pag.ar")
        await _fill_account(other)
    await _login(client, "ana@pag.ar")
    await _fill_account(client)
    ana_id, leo_rows = ana.id, await _count_rows(db_session, leo.id)
    assert all(leo_rows.values()), leo_rows

    response = await client.post(
        f"{API}/account/delete", json={"password": PASSWORD}, headers=_headers(client)
    )
    assert response.status_code == 200, response.text
    assert not any((await _count_rows(db_session, ana_id)).values())
    assert await _count_rows(db_session, leo.id) == leo_rows
    assert "access_token" not in client.cookies
    assert (await _login(client, "ana@pag.ar")).status_code == 401


async def test_the_last_admin_cannot_delete_the_account(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _create_user(db_session, "ana@pag.ar", role="admin")
    await _login(client, "ana@pag.ar")

    async def delete_account() -> Response:
        return await client.post(
            f"{API}/account/delete", json={"password": PASSWORD}, headers=_headers(client)
        )

    refused = await delete_account()
    assert refused.status_code == 409
    assert refused.json()["error"]["code"] == "AUTH_LAST_ADMIN"
    await _create_user(db_session, "leo@pag.ar", role="admin")
    assert (await delete_account()).status_code == 200


async def test_the_download_has_everything_but_secrets_and_other_people(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _create_user(db_session, "ana@pag.ar")
    await _create_user(db_session, "leo@pag.ar")
    await _login(client, "ana@pag.ar")
    await _fill_account(client)

    response = await client.get(f"{API}/account/export")
    assert response.status_code == 200
    assert "attachment" in response.headers["content-disposition"]
    data = json.loads(response.content)
    assert all(data.values())
    assert [user["email"] for user in data["users"]] == ["ana@pag.ar"]
    assert {"100.50", "10.00"} <= {expense["amount"] for expense in data["expenses"]}
    assert data["expenses"][0]["expense_date"] in {"2026-12-10", "2026-12-01", "2026-11-10"}
    assert "refresh_tokens" not in data
    for secret in ("password", "argon2", "token_hash", "leo@pag.ar"):
        assert secret not in response.text
