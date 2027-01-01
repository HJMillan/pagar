from datetime import timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.money import today_ar
from app.services import tax_calculator
from app.services.auth_service import AuthService


async def _create_and_login(
    client: AsyncClient,
    db: AsyncSession,
    *,
    email: str,
    role: str = "user",
) -> str:
    auth_service = AuthService(db, get_settings())
    password = "StrongPassword123!"
    if role == "admin":
        await auth_service.create_admin_user(
            name="Admin", email=email, password=password, province_code="AR-C"
        )
    else:
        await auth_service._create_user_with_defaults(
            name="User", email=email, password=password, role="user", province_code="AR-C"
        )
        await db.commit()

    client.cookies.clear()
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    csrf = resp.cookies.get("csrf_token")
    assert csrf is not None
    return csrf


async def test_recurring_ars_generate_adjust_amount_skip_and_end_date(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="rec_ars@pag.ar", role="admin")
    today = today_ar()

    cats = (await client.get("/api/v1/categories")).json()
    svc_cat = next(c for c in cats if c["name"] == "Servicios")

    # Create manual recurring service (variable amount)
    rec_resp = await client.post(
        "/api/v1/recurring-expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Luz Edesur",
            "kind": "recurring",
            "amount": "25000.00",
            "currency": "ARS",
            "payment_method": "debit",
            "category_id": svc_cat["id"],
            "frequency": "monthly",
            "start_date": today.isoformat(),
            "next_due_date": today.isoformat(),
            "end_date": (today + timedelta(days=45)).isoformat(),
            "auto_create": False,
            "remind_days_before": 5,
        },
    )
    assert rec_resp.status_code == 201
    rec = rec_resp.json()
    rec_id = rec["id"]
    assert rec["due_status"] == "due_today"

    # Generate with adjusted variable amount
    gen_resp = await client.post(
        f"/api/v1/recurring-expenses/{rec_id}/generate",
        headers={"X-CSRF-Token": csrf},
        json={"amount": "28450.50"},
    )
    assert gen_resp.status_code == 201
    gen_data = gen_resp.json()
    assert gen_data["expense"]["amount"] == "28450.50"
    assert gen_data["expense"]["total_ars"] == "28450.50"
    assert gen_data["expense"]["recurring_expense_id"] == rec_id
    assert gen_data["recurring"]["last_generated_date"] == today.isoformat()
    assert gen_data["recurring"]["next_due_date"] > today.isoformat()

    # Skip next cycle -> pushes past end_date and deactivates automatically
    skip_resp = await client.post(
        f"/api/v1/recurring-expenses/{rec_id}/skip",
        headers={"X-CSRF-Token": csrf},
    )
    assert skip_resp.status_code == 200
    assert skip_resp.json()["active"] is False

    # Generating on inactive rule returns 409
    inactive_resp = await client.post(
        f"/api/v1/recurring-expenses/{rec_id}/generate",
        headers={"X-CSRF-Token": csrf},
        json={},
    )
    assert inactive_resp.status_code == 409


async def test_recurring_usd_subscription_applies_bna_rate_and_taxes(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="rec_usd@pag.ar", role="admin")
    today = today_ar()

    # Seed BNA base rate (1000.0000 sell)
    rate_resp = await client.post(
        "/api/v1/exchange-rates",
        headers={"X-CSRF-Token": csrf},
        json={
            "quote_kind": "billete",
            "buy": "950.0000",
            "sell": "1000.0000",
            "rate_date": today.isoformat(),
        },
    )
    assert rate_resp.status_code == 201

    card_id = (
        await client.post(
            "/api/v1/cards",
            headers={"X-CSRF-Token": csrf},
            json={"name": "Visa Suscripciones", "closing_day": 25, "due_day": 5},
        )
    ).json()["id"]

    rec_resp = await client.post(
        "/api/v1/recurring-expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "ChatGPT Plus",
            "kind": "subscription",
            "amount": "20.00",
            "currency": "USD",
            "payment_method": "credit_card",
            "card_id": card_id,
            "expense_origin": "foreign_digital_service",
            "usd_settlement": "ars_card",
            "frequency": "monthly",
            "start_date": today.isoformat(),
            "next_due_date": today.isoformat(),
            "auto_create": True,
            "remind_days_before": 3,
        },
    )
    assert rec_resp.status_code == 201
    rec_id = rec_resp.json()["id"]

    # Unauthorized cron call fails
    no_secret = await client.post("/api/v1/internal/process-recurring")
    assert no_secret.status_code == 401

    # Authorized cron call generates USD credit card expense with 30% + 21% + 2% (CABA) = 53%
    cron_secret = get_settings().cron_secret
    cron_resp = await client.post(
        "/api/v1/internal/process-recurring",
        headers={"X-Cron-Secret": cron_secret},
    )
    assert cron_resp.status_code == 200
    cron_data = cron_resp.json()
    assert cron_data["created_count"] == 1
    assert cron_data["failed_count"] == 0

    # Running cron a second time is idempotent (next_due_date already advanced)
    cron_resp_2 = await client.post(
        "/api/v1/internal/process-recurring",
        headers={"X-Cron-Secret": cron_secret},
    )
    assert cron_resp_2.status_code == 200
    assert cron_resp_2.json()["created_count"] == 0

    # Verify generated expense amounts and statement linkage
    expenses = (await client.get("/api/v1/expenses")).json()["items"]
    generated = next(e for e in expenses if e["recurring_expense_id"] == rec_id)
    assert generated["amount"] == "20.00"
    assert generated["currency"] == "USD"
    assert generated["exchange_rate"] == "1000.0000"
    assert generated["base_amount_ars"] == "20000.00"
    assert generated["charges_ars"] == "10600.00"  # 30% (6000) + 21% (4200) + 2% (400)
    assert generated["total_ars"] == "30600.00"
    assert generated["status"] == "pending_confirmation"
    assert generated["statement_id"] is not None


async def test_auto_create_ignores_manual_rules_and_idempotency(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="rec_manual@pag.ar")
    today = today_ar()

    await client.post(
        "/api/v1/recurring-expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Expensas Manuales",
            "kind": "recurring",
            "amount": "80000.00",
            "currency": "ARS",
            "payment_method": "transfer_wallet",
            "frequency": "monthly",
            "start_date": today.isoformat(),
            "next_due_date": today.isoformat(),
            "auto_create": False,
        },
    )

    cron_resp = await client.post(
        "/api/v1/internal/process-recurring",
        headers={"X-Cron-Secret": get_settings().cron_secret},
    )
    assert cron_resp.status_code == 200
    assert cron_resp.json()["created_count"] == 0


@pytest.mark.parametrize(
    ("total_is_checked", "expected_code"),
    [(True, "COMMON_VALIDATION_ERROR"), (False, "COMMON_INTERNAL_ERROR")],
)
async def test_one_failing_rule_does_not_stop_the_others(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    total_is_checked: bool,
    expected_code: str,
) -> None:
    if not total_is_checked:
        # Let the overflow reach PostgreSQL, as any unexpected database failure would.
        monkeypatch.setattr(tax_calculator, "ensure_storable_total", lambda total: total)
    csrf = await _create_and_login(client, db_session, email="rec_isolated@pag.ar", role="admin")
    today = today_ar()
    rate_resp = await client.post(
        "/api/v1/exchange-rates",
        headers={"X-CSRF-Token": csrf},
        json={
            "quote_kind": "billete",
            "buy": "950.0000",
            "sell": "1000.0000",
            "rate_date": today.isoformat(),
        },
    )
    assert rate_resp.status_code == 201

    common = {
        "kind": "recurring",
        "payment_method": "debit",
        "frequency": "monthly",
        "start_date": today.isoformat(),
        "next_due_date": today.isoformat(),
        "auto_create": True,
    }
    # Fits in the rule, but its ARS equivalent overflows NUMERIC(14, 2)
    overflow_resp = await client.post(
        "/api/v1/recurring-expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            **common,
            "concept": "Monto imposible",
            "amount": "999999999999.99",
            "currency": "USD",
            "expense_origin": "exempt",
            "usd_settlement": "own_usd",
        },
    )
    assert overflow_resp.status_code == 201

    # A different user must still get their expense
    other_csrf = await _create_and_login(client, db_session, email="rec_healthy@pag.ar")
    healthy_resp = await client.post(
        "/api/v1/recurring-expenses",
        headers={"X-CSRF-Token": other_csrf},
        json={**common, "concept": "Alquiler", "amount": "350000.00", "currency": "ARS"},
    )
    assert healthy_resp.status_code == 201

    cron_resp = await client.post(
        "/api/v1/internal/process-recurring",
        headers={"X-Cron-Secret": get_settings().cron_secret},
    )
    assert cron_resp.status_code == 200
    cron_data = cron_resp.json()
    assert cron_data["created_count"] == 1
    assert cron_data["failed_count"] == 1
    assert cron_data["errors"][0]["recurring_id"] == overflow_resp.json()["id"]
    assert cron_data["errors"][0]["error_code"] == expected_code

    items = (await client.get("/api/v1/expenses")).json()["items"]
    assert [item["concept"] for item in items] == ["Alquiler"]


async def test_recurring_rejects_blank_concept(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="rec_blank@pag.ar")
    today = today_ar()
    resp = await client.post(
        "/api/v1/recurring-expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "   ",
            "kind": "recurring",
            "amount": "1000.00",
            "currency": "ARS",
            "payment_method": "debit",
            "frequency": "monthly",
            "start_date": today.isoformat(),
        },
    )
    assert resp.status_code == 422


async def test_unified_calendar_alerts_reminders_and_dashboard(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="calendar@pag.ar")
    today = today_ar()
    yesterday = today - timedelta(days=1)

    # 1. Active card (closing/due dates projected even without statement)
    await client.post(
        "/api/v1/cards",
        headers={"X-CSRF-Token": csrf},
        json={"name": "Master Calendar", "closing_day": 20, "due_day": 5},
    )

    # 2. Overdue subscription
    await client.post(
        "/api/v1/recurring-expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Spotify",
            "kind": "subscription",
            "amount": "5000.00",
            "currency": "ARS",
            "payment_method": "debit",
            "frequency": "monthly",
            "start_date": yesterday.isoformat(),
            "next_due_date": yesterday.isoformat(),
            "auto_create": False,
            "remind_days_before": 3,
        },
    )

    # 3. Manual reminder due soon (today + 2 days — may fall in next month on Dec 30)
    rem_due_date = today + timedelta(days=2)
    rem_resp = await client.post(
        "/api/v1/reminders",
        headers={"X-CSRF-Token": csrf},
        json={
            "title": "Pagar patente",
            "due_date": rem_due_date.isoformat(),
            "amount": "45000.00",
            "currency": "ARS",
            "remind_days_before": 3,
        },
    )
    assert rem_resp.status_code == 201
    rem_id = rem_resp.json()["id"]
    assert rem_resp.json()["due_status"] == "due_soon"

    # Unified calendar includes subscription, card closing & card due in current month
    cal = (
        await client.get(f"/api/v1/due-dates?year={today.year}&month={today.month}")
    ).json()
    source_types = {it["source_type"] for it in cal["items"]}
    assert "subscription" in source_types
    assert "card_closing" in source_types
    assert "card_due" in source_types
    assert cal["overdue_count"] >= 1

    # Reminder appears in its own month calendar (handles month rollover like Dec 30 -> Jan 1)
    rem_cal = (
        await client.get(
            f"/api/v1/due-dates?year={rem_due_date.year}&month={rem_due_date.month}"
        )
    ).json()
    assert any(
        it["source_type"] == "reminder" and it["entity_id"] == rem_id
        for it in rem_cal["items"]
    )

    # Alerts summary (60-day lookahead) & dashboard integration include both overdue & due_soon
    alerts = (await client.get("/api/v1/due-dates/alerts")).json()
    assert alerts["alert_count"] >= 2
    assert alerts["overdue_count"] >= 1
    assert alerts["due_soon_count"] >= 1

    dashboard = (
        await client.get(f"/api/v1/dashboard/summary?year={today.year}&month={today.month}")
    ).json()
    assert dashboard["due_alerts_count"] == alerts["alert_count"]
    assert len(dashboard["upcoming_due_dates"]) >= 2

    # Complete & reopen reminder
    complete_resp = await client.post(
        f"/api/v1/reminders/{rem_id}/complete",
        headers={"X-CSRF-Token": csrf},
    )
    assert complete_resp.status_code == 200
    assert complete_resp.json()["status"] == "completed"
    assert complete_resp.json()["due_status"] == "completed"

    # Double complete returns 409
    dup_complete = await client.post(
        f"/api/v1/reminders/{rem_id}/complete",
        headers={"X-CSRF-Token": csrf},
    )
    assert dup_complete.status_code == 409

    reopen_resp = await client.post(
        f"/api/v1/reminders/{rem_id}/reopen",
        headers={"X-CSRF-Token": csrf},
    )
    assert reopen_resp.status_code == 200
    assert reopen_resp.json()["status"] == "pending"


async def test_recurring_and_reminders_user_isolation(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf_a = await _create_and_login(client, db_session, email="iso_a_rec@pag.ar")
    today = today_ar()

    cats_a = (await client.get("/api/v1/categories")).json()
    cat_a_id = cats_a[0]["id"]

    rec_a_id = (
        await client.post(
            "/api/v1/recurring-expenses",
            headers={"X-CSRF-Token": csrf_a},
            json={
                "concept": "Rec A",
                "kind": "recurring",
                "amount": "10000.00",
                "currency": "ARS",
                "payment_method": "cash",
                "frequency": "monthly",
                "start_date": today.isoformat(),
            },
        )
    ).json()["id"]

    rem_a_id = (
        await client.post(
            "/api/v1/reminders",
            headers={"X-CSRF-Token": csrf_a},
            json={"title": "Rem A", "due_date": today.isoformat()},
        )
    ).json()["id"]

    # Login as user B
    csrf_b = await _create_and_login(client, db_session, email="iso_b_rec@pag.ar")

    assert (await client.get("/api/v1/recurring-expenses")).json() == []
    assert (await client.get("/api/v1/reminders")).json() == []

    # User B cannot access, mutate, generate, skip, or delete user A's items
    assert (
        await client.put(
            f"/api/v1/recurring-expenses/{rec_a_id}",
            headers={"X-CSRF-Token": csrf_b},
            json={
                "concept": "Hacked",
                "kind": "recurring",
                "amount": "1.00",
                "currency": "ARS",
                "payment_method": "cash",
                "frequency": "monthly",
                "start_date": today.isoformat(),
                "next_due_date": today.isoformat(),
            },
        )
    ).status_code == 404
    assert (
        await client.post(
            f"/api/v1/recurring-expenses/{rec_a_id}/generate",
            headers={"X-CSRF-Token": csrf_b},
            json={},
        )
    ).status_code == 404
    assert (
        await client.post(
            f"/api/v1/recurring-expenses/{rec_a_id}/skip",
            headers={"X-CSRF-Token": csrf_b},
        )
    ).status_code == 404
    assert (
        await client.delete(
            f"/api/v1/recurring-expenses/{rec_a_id}",
            headers={"X-CSRF-Token": csrf_b},
        )
    ).status_code == 404

    assert (
        await client.post(
            f"/api/v1/reminders/{rem_a_id}/complete",
            headers={"X-CSRF-Token": csrf_b},
        )
    ).status_code == 404
    assert (
        await client.delete(
            f"/api/v1/reminders/{rem_a_id}",
            headers={"X-CSRF-Token": csrf_b},
        )
    ).status_code == 404

    # User B cannot reference user A's category
    assert (
        await client.post(
            "/api/v1/reminders",
            headers={"X-CSRF-Token": csrf_b},
            json={
                "title": "Bad cat",
                "due_date": today.isoformat(),
                "category_id": cat_a_id,
            },
        )
    ).status_code == 404
