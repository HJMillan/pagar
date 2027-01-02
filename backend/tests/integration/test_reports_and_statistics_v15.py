import csv
import io

from httpx import AsyncClient
from openpyxl import load_workbook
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


async def test_statistics_v15_daily_avg_yoy_and_unusual_increases(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf = await _create_and_login(client, db_session, email="stats_v15@pag.ar")
    cats = (await client.get("/api/v1/categories")).json()
    food = next(c for c in cats if c["name"] == "Alimentación")

    # Previous year Dec 2025: 10000 ARS
    await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Comida Dic 2025",
            "amount": "10000.00",
            "currency": "ARS",
            "payment_method": "debit",
            "category_id": food["id"],
            "expense_date": "2025-12-15",
        },
    )
    # Baseline 3 months (Sep, Oct, Nov 2026): 10000 each -> avg 10000
    for month_str in ("2026-09-10", "2026-10-10", "2026-11-10"):
        await client.post(
            "/api/v1/expenses",
            headers={"X-CSRF-Token": csrf},
            json={
                "concept": f"Comida {month_str}",
                "amount": "10000.00",
                "currency": "ARS",
                "payment_method": "debit",
                "category_id": food["id"],
                "expense_date": month_str,
            },
        )
    # Current month Dec 2026: 15000 -> YoY +50.00%, vs 3m avg +50.00%
    await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf},
        json={
            "concept": "Comida Dic 2026",
            "amount": "15000.00",
            "currency": "ARS",
            "payment_method": "debit",
            "category_id": food["id"],
            "expense_date": "2026-12-10",
        },
    )

    resp = await client.get(
        "/api/v1/statistics?date_from=2026-12-01&date_to=2026-12-30&view_mode=accrual"
    )
    assert resp.status_code == 200
    data = resp.json()

    assert data["active_days"] == 30
    assert data["daily_average_ars"] == "500.00"
    assert len(data["top_categories"]) == 1
    assert data["top_categories"][0]["category_name"] == "Alimentación"

    assert data["year_over_year"] is not None
    assert data["year_over_year"]["previous_year_total_ars"] == "10000.00"
    assert data["year_over_year"]["current_total_ars"] == "15000.00"
    assert data["year_over_year"]["delta_percentage"] == "50.00"

    assert len(data["unusual_increases"]) == 1
    assert data["unusual_increases"][0]["category_name"] == "Alimentación"
    assert data["unusual_increases"][0]["baseline_avg_ars"] == "10000.00"
    assert data["unusual_increases"][0]["increase_pct"] == "50.00"


async def test_reports_csv_xlsx_pdf_auth_view_mode_and_user_isolation(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    # Unauthenticated calls return 401
    for path in (
        "/api/v1/reports/expenses.csv",
        "/api/v1/reports/monthly.xlsx",
        "/api/v1/reports/monthly.pdf",
    ):
        unauth = await client.get(path)
        assert unauth.status_code == 401

    csrf_a = await _create_and_login(client, db_session, email="rep_a@pag.ar", role="admin")

    # Seed rate 1000 for USD test
    await client.post(
        "/api/v1/exchange-rates",
        headers={"X-CSRF-Token": csrf_a},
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
            headers={"X-CSRF-Token": csrf_a},
            json={"name": "Visa Reportes", "closing_day": 24, "due_day": 5},
        )
    ).json()["id"]

    # Credit card USD expense in Dec 2026 -> accrual Dec 2026, cash Jan 2027
    await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": csrf_a},
        json={
            "concept": "Secreto Usuario A",
            "amount": "100.00",
            "currency": "USD",
            "payment_method": "credit_card",
            "card_id": card_id,
            "expense_origin": "foreign_digital_service",
            "usd_settlement": "ars_card",
            "expense_date": "2026-12-10",
        },
    )
    await client.post(
        "/api/v1/incomes",
        headers={"X-CSRF-Token": csrf_a},
        json={
            "concept": "Sueldo A",
            "source_type": "salary",
            "amount": "800000.00",
            "currency": "ARS",
            "income_date": "2026-12-01",
        },
    )

    # CSV accrual includes expense with USD/taxes separated
    csv_accrual = await client.get(
        "/api/v1/reports/expenses.csv?date_from=2026-12-01&date_to=2026-12-31&view_mode=accrual"
    )
    assert csv_accrual.status_code == 200
    assert "text/csv" in csv_accrual.headers["content-type"]
    assert "attachment;" in csv_accrual.headers["content-disposition"]
    assert csv_accrual.headers["cache-control"] == "no-store"
    rows_acc = list(
        csv.DictReader(io.StringIO(csv_accrual.content.decode("utf-8-sig")), delimiter=";")
    )
    assert len(rows_acc) == 1
    assert rows_acc[0]["concepto"] == "Secreto Usuario A"
    assert rows_acc[0]["monto_original"] == "100,00"
    assert rows_acc[0]["impuestos_ars"] == "53000,00"
    assert rows_acc[0]["total_ars"] == "153000,00"

    # CSV cash for Dec 2026 is empty (card due is Jan 2027)
    csv_cash = await client.get(
        "/api/v1/reports/expenses.csv?date_from=2026-12-01&date_to=2026-12-31&view_mode=cash"
    )
    rows_cash = list(
        csv.DictReader(io.StringIO(csv_cash.content.decode("utf-8-sig")), delimiter=";")
    )
    assert len(rows_cash) == 0

    # Excel report parses cleanly with 4 sheets
    xlsx_resp = await client.get(
        "/api/v1/reports/monthly.xlsx?year=2026&month=12&view_mode=accrual"
    )
    assert xlsx_resp.status_code == 200
    assert "spreadsheetml.sheet" in xlsx_resp.headers["content-type"]
    wb = load_workbook(io.BytesIO(xlsx_resp.content))
    assert wb.sheetnames == ["Resumen", "Gastos", "Ingresos", "Presupuestos"]
    assert wb["Gastos"].cell(row=2, column=4).value == "Secreto Usuario A"

    # PDF report is valid binary PDF
    pdf_resp = await client.get(
        "/api/v1/reports/monthly.pdf?year=2026&month=12&view_mode=accrual"
    )
    assert pdf_resp.status_code == 200
    assert "application/pdf" in pdf_resp.headers["content-type"]
    assert pdf_resp.content.startswith(b"%PDF-")

    # User B receives zero rows from User A
    await _create_and_login(client, db_session, email="rep_b@pag.ar")
    csv_b = await client.get("/api/v1/reports/expenses.csv?view_mode=accrual")
    rows_b = list(csv.DictReader(io.StringIO(csv_b.content.decode("utf-8-sig")), delimiter=";"))
    assert rows_b == []

    xlsx_b = await client.get("/api/v1/reports/monthly.xlsx?year=2026&month=12&view_mode=accrual")
    wb_b = load_workbook(io.BytesIO(xlsx_b.content))
    assert wb_b["Gastos"].max_row == 1
    assert wb_b["Ingresos"].max_row == 1
