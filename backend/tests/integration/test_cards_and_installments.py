from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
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


async def test_card_crud_soft_delete_reuse_and_user_isolation(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf_a = await _create_and_login(client, db_session, email="a@pag.ar")

    create_resp = await client.post(
        "/api/v1/cards",
        headers={"X-CSRF-Token": csrf_a},
        json={
            "name": "Visa Galicia",
            "closing_day": 24,
            "due_day": 5,
            "color_token": "card-neutral",
        },
    )
    assert create_resp.status_code == 201
    card_id = create_resp.json()["id"]

    # Duplicate active name -> 409
    dup_resp = await client.post(
        "/api/v1/cards",
        headers={"X-CSRF-Token": csrf_a},
        json={"name": "visa galicia", "closing_day": 20, "due_day": 2},
    )
    assert dup_resp.status_code == 409

    # Isolation: user_b cannot edit or delete user_a's card (404)
    csrf_b = await _create_and_login(client, db_session, email="b@pag.ar")
    assert (
        await client.put(
            f"/api/v1/cards/{card_id}",
            headers={"X-CSRF-Token": csrf_b},
            json={"name": "Hack"},
        )
    ).status_code == 404
    assert (
        await client.delete(f"/api/v1/cards/{card_id}", headers={"X-CSRF-Token": csrf_b})
    ).status_code == 404

    # Soft delete and reuse name as user_a
    csrf_a = await _login_again(client, "a@pag.ar")
    del_resp = await client.delete(f"/api/v1/cards/{card_id}", headers={"X-CSRF-Token": csrf_a})
    assert del_resp.status_code == 204
    recreate_resp = await client.post(
        "/api/v1/cards",
        headers={"X-CSRF-Token": csrf_a},
        json={"name": "Visa Galicia", "closing_day": 24, "due_day": 5},
    )
    assert recreate_resp.status_code == 201


async def _login_again(client: AsyncClient, email: str) -> str:
    client.cookies.clear()
    resp = await client.post(
        "/api/v1/auth/login", json={"email": email, "password": "StrongPassword123!"}
    )
    assert resp.status_code == 200
    csrf = resp.cookies.get("csrf_token")
    assert csrf is not None
    return csrf


async def test_installment_plan_5_of_12_confirm_usd_paid_lock_reopen_and_cancel(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="owner@pag.ar", role="admin")

    # Seed BNA billete 1000.0000
    rate_resp = await client.post(
        "/api/v1/exchange-rates",
        headers={"X-CSRF-Token": csrf},
        json={
            "quote_kind": "billete",
            "buy": "980.0000",
            "sell": "1000.0000",
            "rate_date": "2026-12-01",
        },
    )
    assert rate_resp.status_code == 201

    card_resp = await client.post(
        "/api/v1/cards",
        headers={"X-CSRF-Token": csrf},
        json={"name": "Master BBVA", "closing_day": 24, "due_day": 5},
    )
    assert card_resp.status_code == 201
    card_id = card_resp.json()["id"]

    # Create USD in-progress plan 5/12 (total 1200.00 -> 8 installments of 100.00 each)
    plan_resp = await client.post(
        "/api/v1/installment-plans",
        headers={"X-CSRF-Token": csrf},
        json={
            "card_id": card_id,
            "concept": "MacBook",
            "purchase_date": "2026-12-10",
            "currency": "USD",
            "input_mode": "total",
            "total_amount": "1200.00",
            "total_installments": 12,
            "starting_installment": 5,
            "first_statement_year": 2026,
            "first_statement_month": 12,
            "expense_origin": "foreign_digital_service",
            "usd_settlement": "ars_card",
        },
    )
    assert plan_resp.status_code == 201
    plan = plan_resp.json()
    assert len(plan["installments"]) == 8
    assert [i["installment_number"] for i in plan["installments"]] == [5, 6, 7, 8, 9, 10, 11, 12]
    assert all(i["status"] == "pending_confirmation" for i in plan["installments"])
    # Estimated total at 1000.0000 with RG5617(30)+IVA(21)+IIBB(2) = 153000.00 per installment
    assert plan["installments"][0]["total_ars"] == "153000.00"

    # Commitments should report 8 monthly buckets totaling 800.00 USD capital
    commitments = (await client.get("/api/v1/installment-plans/commitments")).json()
    assert len(commitments) == 8
    assert sum(c["installment_count"] for c in commitments) == 8

    # Confirm December 2026 statement without rate -> 422 STATEMENT_RATE_REQUIRED
    statements = (
        await client.get(f"/api/v1/card-statements?card_id={card_id}&year=2026&month=12")
    ).json()
    assert len(statements) == 1
    dec_stmt_id = statements[0]["id"]

    missing_rate = await client.post(
        f"/api/v1/card-statements/{dec_stmt_id}/confirm",
        headers={"X-CSRF-Token": csrf},
        json={},
    )
    assert missing_rate.status_code == 422
    assert missing_rate.json()["error"]["code"] == "STATEMENT_RATE_REQUIRED"

    # Confirm December statement with 1100.0000 -> recalculates ONLY installment 5
    confirm_resp = await client.post(
        f"/api/v1/card-statements/{dec_stmt_id}/confirm",
        headers={"X-CSRF-Token": csrf},
        json={"official_exchange_rate": "1100.0000"},
    )
    assert confirm_resp.status_code == 200
    confirmed = confirm_resp.json()
    assert confirmed["status"] == "closed"
    assert confirmed["official_exchange_rate"] == "1100.0000"
    assert confirmed["expenses"][0]["status"] == "confirmed"
    assert confirmed["expenses"][0]["rate_source"] == "statement_official"
    # 100.00 * 1100 = 110000.00; 53% taxes = 58300.00 -> 168300.00
    assert confirmed["expenses"][0]["total_ars"] == "168300.00"

    # Installment 6 (Jan 2027) remains untouched at pending_confirmation / 153000.00
    plan_after = (await client.get(f"/api/v1/installment-plans/{plan['id']}")).json()
    assert plan_after["installments"][1]["status"] == "pending_confirmation"
    assert plan_after["installments"][1]["total_ars"] == "153000.00"

    # Mark December statement paid -> locks adding expenses & editing/deleting installment 5
    paid_resp = await client.post(
        f"/api/v1/card-statements/{dec_stmt_id}/mark-paid",
        headers={"X-CSRF-Token": csrf},
    )
    assert paid_resp.status_code == 200
    assert paid_resp.json()["status"] == "paid"

    inst5_id = plan_after["installments"][0]["id"]
    blocked_add = await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Blocked",
            "amount": "1000.00",
            "currency": "ARS",
            "payment_method": "credit_card",
            "card_id": card_id,
            "expense_date": "2026-12-20",
        },
    )
    assert blocked_add.status_code == 409
    assert blocked_add.json()["error"]["code"] == "EXPENSE_STATEMENT_PAID"

    blocked_del = await client.delete(
        f"/api/v1/expenses/{inst5_id}",
        headers={"X-CSRF-Token": csrf},
    )
    assert blocked_del.status_code == 409
    assert blocked_del.json()["error"]["code"] == "EXPENSE_STATEMENT_PAID"

    # Cancel plan -> preserves PAID installment 5, cancels installments 6..12
    cancel_resp = await client.post(
        f"/api/v1/installment-plans/{plan['id']}/cancel",
        headers={"X-CSRF-Token": csrf},
    )
    assert cancel_resp.status_code == 200
    cancelled = cancel_resp.json()
    assert cancelled["status"] == "cancelled"
    assert cancelled["paid_count"] == 1
    assert cancelled["cancelled_count"] == 7
    assert cancelled["pending_count"] == 0

    # Commitments are now empty
    assert (await client.get("/api/v1/installment-plans/commitments")).json() == []

    # Reopen December statement -> status goes back to closed, expense goes back to confirmed
    reopen_resp = await client.post(
        f"/api/v1/card-statements/{dec_stmt_id}/reopen",
        headers={"X-CSRF-Token": csrf},
    )
    assert reopen_resp.status_code == 200
    assert reopen_resp.json()["status"] == "closed"
    assert reopen_resp.json()["expenses"][0]["status"] == "confirmed"


async def test_installment_plan_rejects_excessive_total_installments(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="inst_cap@pag.ar")
    card_resp = await client.post(
        "/api/v1/cards",
        headers={"X-CSRF-Token": csrf},
        json={"name": "Visa Cap", "closing_day": 20, "due_day": 5},
    )
    assert card_resp.status_code == 201
    card_id = card_resp.json()["id"]

    resp = await client.post(
        "/api/v1/installment-plans",
        headers={"X-CSRF-Token": csrf},
        json={
            "card_id": card_id,
            "concept": "Plan Excesivo",
            "purchase_date": "2026-12-10",
            "currency": "ARS",
            "input_mode": "total",
            "total_amount": "120000.00",
            "total_installments": 121,
            "starting_installment": 1,
            "first_statement_year": 2026,
            "first_statement_month": 12,
        },
    )
    assert resp.status_code == 422
    assert resp.json()["error"]["code"] == "COMMON_VALIDATION_ERROR"
