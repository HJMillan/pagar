"""RN-09: guessing one account from many addresses gets slower, without locking its owner out."""

from collections.abc import AsyncGenerator
from datetime import UTC, datetime, timedelta

import pytest
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import set_clock_provider
from app.core.config import get_settings
from app.main import app
from app.models.auth import LoginAttempt
from app.services.auth_service import AuthService

START = datetime(2026, 12, 29, 10, 0, 0, tzinfo=UTC)
EMAIL = "owner@pag.ar"
PASSWORD = "OwnerPassword123!"


@pytest.fixture
async def owner(db_session: AsyncSession) -> None:
    await AuthService(db_session, get_settings()).create_admin_user(
        name="Owner", email=EMAIL, password=PASSWORD
    )
    at(0)


@pytest.fixture
async def attacker(client: AsyncClient) -> AsyncGenerator[AsyncClient, None]:
    """Another browser: it shares the app and database with `client`, not its cookies."""
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as other:
        yield other


def at(seconds: float) -> None:
    set_clock_provider(lambda: START + timedelta(seconds=seconds))


async def login(
    browser: AsyncClient, ip: str, password: str = "wrong-password", email: str = EMAIL
) -> Response:
    return await browser.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
        headers={"X-Forwarded-For": ip},
    )


async def fail_from_five_addresses(browser: AsyncClient) -> None:
    for host in range(1, 6):
        assert (await login(browser, f"10.0.0.{host}")).status_code == 401


async def test_changing_address_does_not_avoid_the_wait_and_it_grows(
    owner: None, attacker: AsyncClient
) -> None:
    await fail_from_five_addresses(attacker)

    blocked = await login(attacker, "10.0.1.1", PASSWORD)
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "AUTH_RATE_LIMITED"
    assert blocked.json()["error"]["details"]["locked_until"] == (
        START + timedelta(seconds=30)
    ).isoformat()

    at(31)
    assert (await login(attacker, "10.0.1.2")).status_code == 401
    at(31 + 31)
    assert (await login(attacker, "10.0.1.3", PASSWORD)).status_code == 429
    at(31 + 61)
    assert (await login(attacker, "10.0.1.4", PASSWORD)).status_code == 200


async def test_the_wait_never_exceeds_fifteen_minutes(
    owner: None, attacker: AsyncClient, db_session: AsyncSession
) -> None:
    for attempt in range(14):
        at(attempt * 901)
        assert (await login(attacker, f"10.0.2.{attempt}")).status_code == 401
    at(13 * 901 + 899)
    assert (await login(attacker, "10.0.3.1", PASSWORD)).status_code == 429
    at(13 * 901 + 901)
    assert (await login(attacker, "10.0.3.1", PASSWORD)).status_code == 200


async def test_known_device_signs_in_while_others_wait(
    owner: None, client: AsyncClient, attacker: AsyncClient
) -> None:
    assert (await login(client, "192.0.2.1", PASSWORD)).status_code == 200
    client.cookies.delete("access_token")
    client.cookies.delete("refresh_token")
    client.cookies.delete("csrf_token")

    await fail_from_five_addresses(attacker)
    assert (await login(attacker, "10.0.1.1", PASSWORD)).status_code == 429
    assert (await login(client, "192.0.2.2", PASSWORD)).status_code == 200


async def test_known_device_of_one_account_waits_on_another(
    owner: None, client: AsyncClient, attacker: AsyncClient, db_session: AsyncSession
) -> None:
    await AuthService(db_session, get_settings()).create_admin_user(
        name="Attacker", email="attacker@pag.ar", password=PASSWORD
    )
    own = await login(attacker, "10.0.0.9", PASSWORD, email="attacker@pag.ar")
    assert own.status_code == 200
    await fail_from_five_addresses(attacker)
    assert (await login(attacker, "10.0.1.1", PASSWORD)).status_code == 429


async def test_unknown_email_waits_like_a_real_one(
    owner: None, attacker: AsyncClient
) -> None:
    for host in range(1, 6):
        reply = await login(attacker, f"10.0.0.{host}", email="nobody@pag.ar")
        assert reply.status_code == 401
    assert (await login(attacker, "10.0.1.1", email="nobody@pag.ar")).status_code == 429


async def test_old_failures_are_forgotten_after_a_day(
    owner: None, attacker: AsyncClient, db_session: AsyncSession
) -> None:
    for host in range(1, 5):
        assert (await login(attacker, f"10.0.0.{host}")).status_code == 401
    at(24 * 3600 + 1)
    assert (await login(attacker, "10.0.0.5")).status_code == 401
    assert (await login(attacker, "10.0.0.6")).status_code == 401
    accounts = (
        await db_session.execute(select(LoginAttempt).where(LoginAttempt.ip_address == "*"))
    ).scalars()
    assert [row.failed_count for row in accounts] == [2]
