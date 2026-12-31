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


async def test_refunds_reduce_net_totals_and_enforce_validations(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="refunds_a@pag.ar")
    cats = (await client.get("/api/v1/categories")).json()
    food = next(c for c in cats if c["name"] == "Alimentación")

    # Create budget of 100k ARS for Dec 2026
    await client.post(
        "/api/v1/budgets",
        headers={"X-CSRF-Token": csrf},
        json={
            "category_id": food["id"],
            "period_year": 2026,
            "period_month": 12,
            "limit_ars": "100000.00",
            "alert_threshold_pct": "80.00",
        },
    )

    # Expense: 100,000 ARS
    parent_resp = await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Supermercado",
            "amount": "100000.00",
            "currency": "ARS",
            "entry_type": "expense",
            "payment_method": "debit",
            "category_id": food["id"],
            "expense_date": "2026-12-05",
        },
    )
    assert parent_resp.status_code == 201
    parent_id = parent_resp.json()["id"]

    # Negative amount rejected
    neg_resp = await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Negativo",
            "amount": "-100.00",
            "currency": "ARS",
            "entry_type": "refund",
            "payment_method": "debit",
            "expense_date": "2026-12-06",
        },
    )
    assert neg_resp.status_code == 422

    # Regular expense with parent_expense_id rejected
    bad_parent_type = await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Bad",
            "amount": "500.00",
            "currency": "ARS",
            "entry_type": "expense",
            "parent_expense_id": parent_id,
            "payment_method": "debit",
            "expense_date": "2026-12-06",
        },
    )
    assert bad_parent_type.status_code == 422

    # Valid refund linked to parent: 25,000 ARS
    refund_resp = await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Reintegro MODO",
            "amount": "25000.00",
            "currency": "ARS",
            "entry_type": "refund",
            "parent_expense_id": parent_id,
            "payment_method": "debit",
            "category_id": food["id"],
            "expense_date": "2026-12-12",
        },
    )
    assert refund_resp.status_code == 201
    refund_id = refund_resp.json()["id"]
    assert refund_resp.json()["entry_type"] == "refund"
    assert refund_resp.json()["parent_expense_id"] == parent_id

    # Refund pointing to another refund rejected
    nested_refund = await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Reintegro anidado",
            "amount": "100.00",
            "currency": "ARS",
            "entry_type": "refund",
            "parent_expense_id": refund_id,
            "payment_method": "debit",
            "expense_date": "2026-12-13",
        },
    )
    assert nested_refund.status_code == 422

    # Filter by entry_type=refund returns only the refund
    filtered = (await client.get("/api/v1/expenses?entry_type=refund")).json()["items"]
    assert len(filtered) == 1
    assert filtered[0]["id"] == refund_id

    # Dashboard, Statistics, and Budget all reflect net 75,000.00
    dash = (await client.get("/api/v1/dashboard/summary?year=2026&month=12")).json()
    assert dash["totals"]["total_equivalent_ars"] == "75000.00"
    assert dash["totals"]["ars_only_expenses_ars"] == "75000.00"

    stats = (
        await client.get("/api/v1/statistics?date_from=2026-12-01&date_to=2026-12-31")
    ).json()
    assert stats["totals"]["total_equivalent_ars"] == "75000.00"

    budgets = (await client.get("/api/v1/budgets?year=2026&month=12")).json()
    assert budgets["category_budgets"][0]["spent_ars"] == "75000.00"
    assert budgets["category_budgets"][0]["status"] == "ok"

    # Cross-user parent_expense_id returns 404
    csrf_b = await _create_and_login(client, db_session, email="refunds_b@pag.ar")
    cross_resp = await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf_b},
        json={
            "concept": "Cross refund",
            "amount": "1000.00",
            "currency": "ARS",
            "entry_type": "refund",
            "parent_expense_id": parent_id,
            "payment_method": "debit",
            "expense_date": "2026-12-15",
        },
    )
    assert cross_resp.status_code == 404


async def test_mixed_usd_statement_confirmation_and_isolation(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="mixed_usd@pag.ar", role="admin")

    # Seed base rate 1000
    await client.post(
        "/api/v1/exchange-rates",
        headers={"X-CSRF-Token": csrf},
        json={
            "quote_kind": "billete",
            "buy": "950.0000",
            "sell": "1000.0000",
            "rate_date": "2026-12-10",
        },
    )
    card_id = (
        await client.post(
            "/api/v1/cards",
            headers={"X-CSRF-Token": csrf},
            json={"name": "Visa Mixta", "closing_day": 25, "due_day": 5},
        )
    ).json()["id"]

    # Two USD credit card expenses in same statement
    exp1 = (
        await client.post(
            "/api/v1/expenses",
            headers={"X-CSRF-Token": csrf},
            json={
                "concept": "AWS USD",
                "amount": "100.00",
                "currency": "USD",
                "payment_method": "credit_card",
                "card_id": card_id,
                "expense_origin": "foreign_digital_service",
                "usd_settlement": "ars_card",
                "expense_date": "2026-12-10",
            },
        )
    ).json()
    exp2 = (
        await client.post(
            "/api/v1/expenses",
            headers={"X-CSRF-Token": csrf},
            json={
                "concept": "OpenAI USD",
                "amount": "50.00",
                "currency": "USD",
                "payment_method": "credit_card",
                "card_id": card_id,
                "expense_origin": "foreign_digital_service",
                "usd_settlement": "ars_card",
                "expense_date": "2026-12-12",
            },
        )
    ).json()
    stmt_id = exp1["statement_id"]
    assert exp2["statement_id"] == stmt_id

    # Confirm expense 1 individually at rate 1000 switching to own_usd (21% + 2% = 23%, NO 30%)
    ind_resp = await client.post(
        f"/api/v1/card-statements/{stmt_id}/expenses/{exp1['id']}/confirm",
        headers={"X-CSRF-Token": csrf},
        json={"official_exchange_rate": "1000.0000", "usd_settlement": "own_usd"},
    )
    assert ind_resp.status_code == 200
    ind_data = ind_resp.json()
    assert ind_data["status"] == "open"
    assert ind_data["pending_usd_count"] == 1
    updated_e1 = next(e for e in ind_data["expenses"] if e["id"] == exp1["id"])
    assert updated_e1["status"] == "confirmed"
    assert updated_e1["usd_settlement"] == "own_usd"
    assert updated_e1["exchange_rate"] == "1000.0000"
    assert updated_e1["charges_ars"] == "23000.00"
    assert updated_e1["total_ars"] == "123000.00"

    # Close statement confirming remaining USD (exp2) at rate 1100 (exp1 MUST remain at 1000!)
    close_resp = await client.post(
        f"/api/v1/card-statements/{stmt_id}/confirm",
        headers={"X-CSRF-Token": csrf},
        json={"official_exchange_rate": "1100.0000"},
    )
    assert close_resp.status_code == 200
    closed = close_resp.json()
    assert closed["status"] == "closed"
    assert closed["pending_usd_count"] == 0
    final_e1 = next(e for e in closed["expenses"] if e["id"] == exp1["id"])
    final_e2 = next(e for e in closed["expenses"] if e["id"] == exp2["id"])
    assert final_e1["exchange_rate"] == "1000.0000"
    assert final_e1["total_ars"] == "123000.00"
    assert final_e2["exchange_rate"] == "1100.0000"
    # 50 * 1100 = 55000 + 53% (29150) = 84150
    assert final_e2["total_ars"] == "84150.00"

    # Mark statement paid -> individual confirm now rejected with 409
    paid_resp = await client.post(
        f"/api/v1/card-statements/{stmt_id}/mark-paid",
        headers={"X-CSRF-Token": csrf},
    )
    assert paid_resp.status_code == 200
    locked_resp = await client.post(
        f"/api/v1/card-statements/{stmt_id}/expenses/{exp1['id']}/confirm",
        headers={"X-CSRF-Token": csrf},
        json={"official_exchange_rate": "1200.0000"},
    )
    assert locked_resp.status_code == 409

    # Cross-user confirm returns 404
    csrf_b = await _create_and_login(client, db_session, email="mixed_other@pag.ar")
    cross_confirm = await client.post(
        f"/api/v1/card-statements/{stmt_id}/expenses/{exp1['id']}/confirm",
        headers={"X-CSRF-Token": csrf_b},
        json={"official_exchange_rate": "1200.0000"},
    )
    assert cross_confirm.status_code == 404
