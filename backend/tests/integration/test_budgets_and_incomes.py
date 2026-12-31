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


async def test_budgets_crud_uniqueness_copy_previous_and_view_mode_parity(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="budgets@pag.ar", role="admin")

    # Fetch a category
    cats = (await client.get("/api/v1/categories")).json()
    food_cat = next(c for c in cats if c["name"] == "Alimentación")

    # Create general budget for Dec 2026
    gen_resp = await client.post(
        "/api/v1/budgets",
        headers={"X-CSRF-Token": csrf},
        json={
            "category_id": None,
            "period_year": 2026,
            "period_month": 12,
            "limit_ars": "100000.00",
            "alert_threshold_pct": "80.00",
        },
    )
    assert gen_resp.status_code == 201
    gen_id = gen_resp.json()["id"]

    # Duplicate active general budget returns 409
    dup_resp = await client.post(
        "/api/v1/budgets",
        headers={"X-CSRF-Token": csrf},
        json={
            "category_id": None,
            "period_year": 2026,
            "period_month": 12,
            "limit_ars": "150000.00",
        },
    )
    assert dup_resp.status_code == 409

    # Create category budget for Dec 2026
    cat_budget_resp = await client.post(
        "/api/v1/budgets",
        headers={"X-CSRF-Token": csrf},
        json={
            "category_id": food_cat["id"],
            "period_year": 2026,
            "period_month": 12,
            "limit_ars": "50000.00",
            "alert_threshold_pct": "80.00",
        },
    )
    assert cat_budget_resp.status_code == 201

    # Card with closing_day=24, due_day=5 (Dec purchase -> accrual Dec 2026, cash Jan 2027)
    card_id = (
        await client.post(
            "/api/v1/cards",
            headers={"X-CSRF-Token": csrf},
            json={"name": "Visa Budget", "closing_day": 24, "due_day": 5},
        )
    ).json()["id"]

    # Expense 1: Food debit in Dec 2026 = 45000.00 (90% of category budget -> warning)
    await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Supermercado",
            "amount": "45000.00",
            "currency": "ARS",
            "payment_method": "debit",
            "category_id": food_cat["id"],
            "expense_date": "2026-12-10",
        },
    )
    # Expense 2: Credit card in Dec 2026 = 60000.00 (accrual Dec, cash Jan)
    await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Electro",
            "amount": "60000.00",
            "currency": "ARS",
            "payment_method": "credit_card",
            "card_id": card_id,
            "expense_date": "2026-12-12",
        },
    )

    # Accrual Dec 2026: general spent = 105000.00 (exceeded), food spent = 45000.00 (warning)
    accrual = (
        await client.get("/api/v1/budgets?year=2026&month=12&view_mode=accrual")
    ).json()
    assert accrual["general_budget"]["spent_ars"] == "105000.00"
    assert accrual["general_budget"]["remaining_ars"] == "-5000.00"
    assert accrual["general_budget"]["status"] == "exceeded"
    assert accrual["category_budgets"][0]["spent_ars"] == "45000.00"
    assert accrual["category_budgets"][0]["status"] == "warning"
    assert accrual["alerts_count"] == 2

    # Cash Dec 2026: general spent = 45000.00 (ok)
    cash = (
        await client.get("/api/v1/budgets?year=2026&month=12&view_mode=cash")
    ).json()
    assert cash["general_budget"]["spent_ars"] == "45000.00"
    assert cash["general_budget"]["status"] == "ok"
    assert cash["alerts_count"] == 1

    # Dashboard includes budget_alerts aligned with view_mode
    dash_accrual = (
        await client.get("/api/v1/dashboard/summary?year=2026&month=12&view_mode=accrual")
    ).json()
    assert len(dash_accrual["budget_alerts"]) == 2
    assert dash_accrual["budget_alerts"][0]["status"] == "exceeded"

    # Copy Dec 2026 -> Jan 2027 (idempotent)
    copy1 = (
        await client.post(
            "/api/v1/budgets/copy-previous",
            headers={"X-CSRF-Token": csrf},
            json={"target_year": 2027, "target_month": 1},
        )
    ).json()
    assert copy1 == {"copied_count": 2, "skipped_count": 0}

    copy2 = (
        await client.post(
            "/api/v1/budgets/copy-previous",
            headers={"X-CSRF-Token": csrf},
            json={"target_year": 2027, "target_month": 1},
        )
    ).json()
    assert copy2 == {"copied_count": 0, "skipped_count": 2}

    # Soft-delete general budget frees uniqueness slot
    del_resp = await client.delete(
        f"/api/v1/budgets/{gen_id}",
        headers={"X-CSRF-Token": csrf},
    )
    assert del_resp.status_code == 204
    recreate = await client.post(
        "/api/v1/budgets",
        headers={"X-CSRF-Token": csrf},
        json={
            "category_id": None,
            "period_year": 2026,
            "period_month": 12,
            "limit_ars": "200000.00",
        },
    )
    assert recreate.status_code == 201


async def test_incomes_usd_without_taxes_and_monthly_balance_parity(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="incomes@pag.ar", role="admin")

    # Seed BNA rate 1000.0000 sell / 980.0000 buy
    await client.post(
        "/api/v1/exchange-rates",
        headers={"X-CSRF-Token": csrf},
        json={
            "quote_kind": "billete",
            "buy": "980.0000",
            "sell": "1000.0000",
            "rate_date": "2026-12-01",
        },
    )

    # Preview USD income requires CSRF token
    preview_no_csrf = await client.post(
        "/api/v1/incomes/preview",
        json={
            "amount": "500.00",
            "currency": "USD",
            "income_date": "2026-12-05",
            "quote_kind": "billete",
            "rate_side": "buy",
        },
    )
    assert preview_no_csrf.status_code == 403
    assert preview_no_csrf.json()["error"]["code"] == "AUTH_CSRF_INVALID"

    # Preview USD income (fallback date Dec 5 -> Dec 1, NO taxes!)
    prev = (
        await client.post(
            "/api/v1/incomes/preview",
            headers={"X-CSRF-Token": csrf},
            json={
                "amount": "500.00",
                "currency": "USD",
                "income_date": "2026-12-05",
                "quote_kind": "billete",
                "rate_side": "buy",
            },
        )
    ).json()
    assert prev["exchange_rate"] == "980.0000"
    assert prev["amount_ars"] == "490000.00"
    assert prev["is_fallback_date"] is True
    assert prev["is_manual_rate"] is False

    # Create ARS salary + USD freelance income
    ars_inc = await client.post(
        "/api/v1/incomes",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Sueldo diciembre",
            "source_type": "salary",
            "amount": "600000.00",
            "currency": "ARS",
            "income_date": "2026-12-01",
        },
    )
    assert ars_inc.status_code == 201

    usd_inc = await client.post(
        "/api/v1/incomes",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Proyecto exterior",
            "source_type": "freelance",
            "amount": "500.00",
            "currency": "USD",
            "income_date": "2026-12-05",
            "quote_kind": "billete",
            "rate_side": "buy",
        },
    )
    assert usd_inc.status_code == 201
    assert usd_inc.json()["amount_ars"] == "490000.00"

    # Manual rate override on update
    usd_id = usd_inc.json()["id"]
    upd = await client.put(
        f"/api/v1/incomes/{usd_id}",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Proyecto exterior",
            "source_type": "freelance",
            "amount": "400.00",
            "currency": "USD",
            "income_date": "2026-12-05",
            "manual_exchange_rate": "1000.0000",
        },
    )
    assert upd.status_code == 200
    assert upd.json()["amount_ars"] == "400000.00"
    assert upd.json()["is_manual_rate"] is True

    # Add 250000.00 ARS expense
    await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Alquiler",
            "amount": "250000.00",
            "currency": "ARS",
            "payment_method": "transfer_wallet",
            "expense_date": "2026-12-02",
        },
    )

    # Monthly balance: income = 1,000,000.00, expenses = 250,000.00, net = 750,000.00, 75.00%
    balance = (
        await client.get("/api/v1/incomes/balance?year=2026&month=12&view_mode=accrual")
    ).json()
    assert balance["total_income_ars"] == "1000000.00"
    assert balance["ars_income_ars"] == "600000.00"
    assert balance["usd_income_usd"] == "400.00"
    assert balance["usd_income_ars"] == "400000.00"
    assert balance["total_expenses_ars"] == "250000.00"
    assert balance["net_balance_ars"] == "750000.00"
    assert balance["savings_rate_pct"] == "75.00"

    # Dashboard summary balance matches exactly
    dash = (
        await client.get("/api/v1/dashboard/summary?year=2026&month=12&view_mode=accrual")
    ).json()
    assert dash["balance"]["total_income_ars"] == "1000000.00"
    assert dash["balance"]["total_expenses_ars"] == "250000.00"
    assert dash["balance"]["net_balance_ars"] == "750000.00"
    assert dash["balance"]["savings_rate_pct"] == "75.00"


async def test_budgets_and_incomes_strict_multi_user_isolation(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf_a = await _create_and_login(client, db_session, email="iso_a_v15@pag.ar")
    cat_a = (await client.get("/api/v1/categories")).json()[0]
    budget_a = (
        await client.post(
            "/api/v1/budgets",
            headers={"X-CSRF-Token": csrf_a},
            json={
                "category_id": cat_a["id"],
                "period_year": 2026,
                "period_month": 12,
                "limit_ars": "50000.00",
            },
        )
    ).json()
    income_a = (
        await client.post(
            "/api/v1/incomes",
            headers={"X-CSRF-Token": csrf_a},
            json={
                "concept": "Sueldo A",
                "source_type": "salary",
                "amount": "100000.00",
                "currency": "ARS",
                "income_date": "2026-12-01",
            },
        )
    ).json()

    csrf_b = await _create_and_login(client, db_session, email="iso_b_v15@pag.ar")

    # User B sees empty lists and cannot touch User A resources (404)
    assert (await client.get("/api/v1/budgets?year=2026&month=12")).json()["category_budgets"] == []
    assert (await client.get("/api/v1/incomes")).json()["total"] == 0

    assert (
        await client.put(
            f"/api/v1/budgets/{budget_a['id']}",
            headers={"X-CSRF-Token": csrf_b},
            json={"limit_ars": "1.00", "alert_threshold_pct": "50.00"},
        )
    ).status_code == 404
    assert (
        await client.delete(
            f"/api/v1/budgets/{budget_a['id']}",
            headers={"X-CSRF-Token": csrf_b},
        )
    ).status_code == 404
    assert (
        await client.post(
            "/api/v1/budgets",
            headers={"X-CSRF-Token": csrf_b},
            json={
                "category_id": cat_a["id"],
                "period_year": 2026,
                "period_month": 12,
                "limit_ars": "10000.00",
            },
        )
    ).status_code == 404
    assert (
        await client.put(
            f"/api/v1/incomes/{income_a['id']}",
            headers={"X-CSRF-Token": csrf_b},
            json={
                "concept": "Robado",
                "source_type": "salary",
                "amount": "1.00",
                "currency": "ARS",
                "income_date": "2026-12-01",
            },
        )
    ).status_code == 404
    assert (
        await client.delete(
            f"/api/v1/incomes/{income_a['id']}",
            headers={"X-CSRF-Token": csrf_b},
        )
    ).status_code == 404


async def test_monthly_balance_subtracts_refunds_from_expenses(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="refund_bal@pag.ar")

    await client.post(
        "/api/v1/incomes",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Sueldo",
            "source_type": "salary",
            "amount": "100000.00",
            "currency": "ARS",
            "income_date": "2026-12-01",
        },
    )
    await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Compra",
            "amount": "40000.00",
            "currency": "ARS",
            "entry_type": "expense",
            "payment_method": "debit",
            "expense_date": "2026-12-05",
        },
    )
    await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Devolución parcial",
            "amount": "10000.00",
            "currency": "ARS",
            "entry_type": "refund",
            "payment_method": "debit",
            "expense_date": "2026-12-06",
        },
    )

    bal = (await client.get("/api/v1/incomes/balance?year=2026&month=12&view_mode=accrual")).json()
    assert bal["total_income_ars"] == "100000.00"
    assert bal["total_expenses_ars"] == "30000.00"
    assert bal["net_balance_ars"] == "70000.00"
    assert bal["savings_rate_pct"] == "70.00"
