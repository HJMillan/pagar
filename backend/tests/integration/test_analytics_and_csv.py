from datetime import date

import pytest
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


async def test_dashboard_accrual_vs_cash_matches_expenses_and_isolates_users(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="dash@pag.ar", role="admin")

    # Seed BNA rate 1000.0000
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

    # Create card closing day 24, due day 5 (Dec statement closes 2026-12-24, due 2027-01-05)
    card_resp = await client.post(
        "/api/v1/cards",
        headers={"X-CSRF-Token": csrf},
        json={"name": "Visa Test", "closing_day": 24, "due_day": 5},
    )
    assert card_resp.status_code == 201
    card_id = card_resp.json()["id"]

    # ARS debit expense on 2026-12-10
    await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Supermercado",
            "amount": "50000.00",
            "currency": "ARS",
            "payment_method": "debit",
            "expense_date": "2026-12-10",
        },
    )

    # USD credit card expense on 2026-12-15 -> due 2027-01-05
    await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Steam Card",
            "amount": "100.00",
            "currency": "USD",
            "payment_method": "credit_card",
            "card_id": card_id,
            "expense_origin": "foreign_digital_service",
            "usd_settlement": "own_usd",
            "expense_date": "2026-12-15",
        },
    )

    # Accrual Dec 2026: BOTH expenses (50000 + 123000 = 173000.00)
    accrual_dec = (
        await client.get("/api/v1/dashboard/summary?year=2026&month=12&view_mode=accrual")
    ).json()
    assert accrual_dec["totals"] == {
        "total_equivalent_ars": "173000.00",
        "ars_only_expenses_ars": "50000.00",
        "usd_capital_usd": "100.00",
        "usd_taxes_ars": "23000.00",
        "usd_equivalent_ars": "123000.00",
        "expense_count": 2,
    }
    list_dec = (
        await client.get("/api/v1/expenses?year=2026&month=12&view_mode=accrual")
    ).json()
    assert list_dec["total"] == 2

    # Cash Dec 2026: ONLY debit 50000.00; Cash Jan 2027: ONLY card USD 123000.00
    cash_dec = (
        await client.get("/api/v1/dashboard/summary?year=2026&month=12&view_mode=cash")
    ).json()
    assert cash_dec["totals"]["total_equivalent_ars"] == "50000.00"
    assert cash_dec["totals"]["expense_count"] == 1

    cash_jan = (
        await client.get("/api/v1/dashboard/summary?year=2027&month=1&view_mode=cash")
    ).json()
    assert cash_jan["totals"]["total_equivalent_ars"] == "123000.00"
    assert cash_jan["totals"]["usd_capital_usd"] == "100.00"
    assert cash_jan["totals"]["expense_count"] == 1

    # Statistics filtered by USD origin
    stats = (
        await client.get(
            "/api/v1/statistics?currency=USD&expense_origin=foreign_digital_service&view_mode=cash"
        )
    ).json()
    assert stats["totals"]["total_equivalent_ars"] == "123000.00"
    assert stats["by_origin"][0]["expense_origin"] == "foreign_digital_service"

    # User B sees zero data from User A
    await _create_and_login(client, db_session, email="other@pag.ar")
    other_dash = (
        await client.get("/api/v1/dashboard/summary?year=2026&month=12&view_mode=accrual")
    ).json()
    assert other_dash["totals"]["expense_count"] == 0
    assert other_dash["totals"]["total_equivalent_ars"] == "0.00"


async def test_month_in_progress_is_compared_with_the_same_days_of_the_previous_month(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    csrf = await _create_and_login(client, db_session, email="fair-comparison@pag.ar")
    for expense_date, amount in (
        ("2027-01-10", "1000.00"),
        ("2027-01-31", "500.00"),
        ("2027-02-10", "1200.00"),
        ("2027-02-20", "9000.00"),  # Still to come: an instalment, for example
        ("2027-03-28", "3000.00"),
    ):
        resp = await client.post(
            "/api/v1/expenses",
            headers={"X-CSRF-Token": csrf},
            json={
                "concept": expense_date,
                "amount": amount,
                "currency": "ARS",
                "payment_method": "debit",
                "expense_date": expense_date,
            },
        )
        assert resp.status_code == 201, resp.text

    async def comparison(today: date, month: int) -> dict[str, str | int | None]:
        monkeypatch.setattr("app.services.analytics_service.today_ar", lambda: today)
        resp = await client.get(
            f"/api/v1/dashboard/summary?year=2027&month={month}&view_mode=accrual"
        )
        data: dict[str, str | int | None] = resp.json()["previous_period_comparison"]
        return data

    assert await comparison(date(2027, 2, 15), 2) == {
        "previous_total_equivalent_ars": "1000.00",
        "delta_ars": "200.00",
        "delta_percentage": "20.00",
        "until_day": 15,
    }
    whole_months = {
        "previous_total_equivalent_ars": "1500.00",
        "delta_ars": "8700.00",
        "delta_percentage": "580.00",
        "until_day": None,
    }
    # Finished months, including the one that ends today, are compared whole
    assert await comparison(date(2027, 2, 28), 2) == whole_months
    assert await comparison(date(2027, 3, 1), 2) == whole_months
    # The previous month is shorter: it counts whole
    march = await comparison(date(2027, 3, 30), 3)
    assert march["previous_total_equivalent_ars"] == "10200.00"
    assert march["until_day"] == 30


async def test_csv_template_and_all_or_nothing_import(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="csv@pag.ar", role="admin")

    # Template download
    tpl_resp = await client.get("/api/v1/expenses/import/template")
    assert tpl_resp.status_code == 200
    assert "text/csv" in tpl_resp.headers["content-type"]
    assert tpl_resp.content.decode("utf-8-sig").startswith("fecha_gasto;concepto;monto_original;")

    # Invalid CSV (row 4 has unknown category 'Inexistente') -> rollback ALL rows
    invalid_csv = (
        "expense_date,concept,amount,currency,payment_method,category_name,"
        "tag_names,card_name,expense_origin,usd_settlement,manual_exchange_rate,notes\n"
        "2026-12-01,Cafe 1,2500.00,ARS,cash,Alimentación,,,,,,\n"
        "2026-12-02,Cafe 2,3500.00,ARS,cash,Alimentación,,,,,,\n"
        "2026-12-03,Bad Cat,4500.00,ARS,cash,Inexistente,,,,,,\n"
    ).encode()

    bad_resp = await client.post(
        "/api/v1/expenses/import/csv",
        headers={"X-CSRF-Token": csrf},
        files={"file": ("gastos.csv", invalid_csv, "text/csv")},
    )
    assert bad_resp.status_code == 422
    bad_body = bad_resp.json()
    assert bad_body["error"]["code"] == "CSV_VALIDATION_FAILED"
    assert bad_body["error"]["details"]["errors"][0]["row"] == 4
    assert bad_body["error"]["details"]["errors"][0]["column"] == "category_name"

    # Verify ZERO rows persisted
    assert (await client.get("/api/v1/expenses")).json()["total"] == 0

    # Valid CSV (1 ARS + 1 USD with manual rate) -> imports both atomically
    valid_csv = (
        "expense_date,concept,amount,currency,payment_method,category_name,"
        "tag_names,card_name,expense_origin,usd_settlement,manual_exchange_rate,notes\n"
        "2026-12-01,Panaderia CSV,10000.00,ARS,debit,Alimentación,,,,,,\n"
        "2026-12-02,Steam CSV,100.00,USD,debit,Entretenimiento,,,"
        "foreign_digital_service,own_usd,1000.0000,\n"
    ).encode()

    ok_resp = await client.post(
        "/api/v1/expenses/import/csv",
        headers={"X-CSRF-Token": csrf},
        files={"file": ("ok.csv", valid_csv, "text/csv")},
    )
    assert ok_resp.status_code == 201
    assert ok_resp.json() == {"imported_count": 2, "total_ars": "133000.00"}
    assert (await client.get("/api/v1/expenses")).json()["total"] == 2


async def test_csv_import_rejects_oversized_upload_at_route_boundary(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    csrf = await _create_and_login(client, db_session, email="csv_big@pag.ar", role="user")
    settings = get_settings()
    monkeypatch.setattr(settings, "csv_max_file_bytes", 64)

    oversized_csv = (
        b"expense_date,concept,amount,currency,payment_method,category_name,"
        b"tag_names,card_name,expense_origin,usd_settlement,manual_exchange_rate,notes\n"
        b"2026-12-01,Gasto grande,100.00,ARS,cash,,,,,,,\n"
    )
    assert len(oversized_csv) > 64

    resp = await client.post(
        "/api/v1/expenses/import/csv",
        headers={"X-CSRF-Token": csrf},
        files={"file": ("big.csv", oversized_csv, "text/csv")},
    )
    assert resp.status_code == 422
    assert resp.json()["error"]["code"] == "CSV_INVALID_FORMAT"
