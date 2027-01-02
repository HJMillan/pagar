import csv
import io
from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import uuid4

from openpyxl import load_workbook

from app.models.category import Category
from app.models.expense import Expense
from app.schemas.analytics import (
    CategoryBreakdownItem,
    DashboardTotals,
    MonthlyBalanceSummary,
    PreviousPeriodComparison,
)
from app.schemas.budget import BudgetStatusResponse
from app.schemas.income import IncomeResponse
from app.services.csv_format import sanitize_csv_cell
from app.services.report_builders import (
    MonthlyReportData,
    build_expenses_csv,
    build_monthly_excel,
    build_monthly_pdf,
)
from app.services.statistics_calculator import (
    CategoryCurrentMetric,
    compute_active_days,
    compute_daily_average,
    compute_year_over_year,
    detect_unusual_increases,
    subtract_one_year,
)


def test_subtract_one_year_handles_leap_day() -> None:
    assert subtract_one_year(date(2024, 2, 29)) == date(2023, 2, 28)
    assert subtract_one_year(date(2026, 12, 30)) == date(2025, 12, 30)


def test_compute_active_days_and_daily_average() -> None:
    assert compute_active_days([]) == 0
    assert compute_daily_average(Decimal("10000.00"), 0) == Decimal("0.00")
    assert (
        compute_active_days(
            [], date_from=date(2026, 12, 1), date_to=date(2026, 12, 31)
        )
        == 31
    )
    assert compute_active_days([date(2026, 12, 10), date(2026, 12, 14)]) == 5
    assert compute_daily_average(Decimal("100.00"), 3) == Decimal("33.33")
    assert compute_daily_average(Decimal("1000.00"), 4) == Decimal("250.00")


def test_compute_year_over_year() -> None:
    yoy = compute_year_over_year(
        current_total=Decimal("150000.00"),
        previous_year_total=Decimal("100000.00"),
        current_label="12/2026",
        previous_label="12/2025",
    )
    assert yoy.delta_ars == Decimal("50000.00")
    assert yoy.delta_percentage == Decimal("50.00")

    yoy_zero = compute_year_over_year(
        current_total=Decimal("10000.00"),
        previous_year_total=Decimal("0.00"),
        current_label="12/2026",
        previous_label="12/2025",
    )
    assert yoy_zero.delta_percentage is None


def test_detect_unusual_increases_threshold_boundaries() -> None:
    cat_high = uuid4()
    cat_edge_below = uuid4()
    cat_no_base = uuid4()

    alerts = detect_unusual_increases(
        current_categories=[
            CategoryCurrentMetric(
                category_id=cat_high,
                category_name="Alimentación",
                color_token="category-1",
                current_ars=Decimal("12500.00"),
            ),
            CategoryCurrentMetric(
                category_id=cat_edge_below,
                category_name="Transporte",
                color_token="category-2",
                current_ars=Decimal("12499.00"),
            ),
            CategoryCurrentMetric(
                category_id=cat_no_base,
                category_name="Nueva",
                color_token="category-3",
                current_ars=Decimal("50000.00"),
            ),
        ],
        baseline_3m_totals={
            cat_high: Decimal("30000.00"),  # avg 10000 -> +25.00% (alert!)
            cat_edge_below: Decimal("30000.00"),  # avg 10000 -> +24.99% (no alert)
        },
    )
    assert len(alerts) == 1
    assert alerts[0].category_id == cat_high
    assert alerts[0].baseline_avg_ars == Decimal("10000.00")
    assert alerts[0].increase_pct == Decimal("25.00")


def test_sanitize_csv_cell_prevents_formula_injection() -> None:
    assert sanitize_csv_cell("=SUM(A1:A2)") == "'=SUM(A1:A2)"
    assert sanitize_csv_cell("+cmd|' /C calc'!A0") == "'+cmd|' /C calc'!A0"
    assert sanitize_csv_cell("-100") == "'-100"
    assert sanitize_csv_cell("@evil") == "'@evil"
    assert sanitize_csv_cell(" =HYPERLINK(\"https://evil.example\")") == (
        "' =HYPERLINK(\"https://evil.example\")"
    )
    assert sanitize_csv_cell("\n=1+1") == "'\n=1+1"
    assert sanitize_csv_cell("\t+cmd") == "'\t+cmd"
    assert sanitize_csv_cell("|cmd") == "'|cmd"
    assert sanitize_csv_cell("Supermercado Día") == "Supermercado Día"
    assert sanitize_csv_cell(None) == ""


def _sample_report() -> MonthlyReportData:
    cat = Category(id=uuid4(), user_id=uuid4(), name="Alimentación", color_token="category-1")
    exp_usd = Expense(
        id=uuid4(),
        user_id=uuid4(),
        category_id=cat.id,
        concept="Suscripción nube — diseño",
        amount=Decimal("100.00"),
        currency="USD",
        payment_method="credit_card",
        expense_origin="foreign_digital_service",
        usd_settlement="ars_card",
        expense_date=date(2026, 12, 10),
        exchange_rate=Decimal("1000.0000"),
        base_amount_ars=Decimal("100000.00"),
        charges_ars=Decimal("53000.00"),
        total_ars=Decimal("153000.00"),
        status="pending_confirmation",
        notes="=SUM(1,2)",
    )
    exp_usd.category = cat
    exp_usd.tags = []

    now = datetime(2026, 12, 30, 18, 0, tzinfo=UTC)
    income = IncomeResponse(
        id=uuid4(),
        concept="Sueldo español año nuevo",
        source_type="salary",
        amount="500000.00",
        currency="ARS",
        income_date=date(2026, 12, 1),
        exchange_rate=None,
        quote_kind=None,
        rate_side=None,
        rate_source=None,
        rate_date=None,
        is_manual_rate=False,
        amount_ars="500000.00",
        notes=None,
        created_at=now,
        updated_at=now,
    )
    budget = BudgetStatusResponse(
        id=uuid4(),
        category_id=None,
        category=None,
        period_year=2026,
        period_month=12,
        limit_ars="200000.00",
        alert_threshold_pct="80.00",
        spent_ars="153000.00",
        remaining_ars="47000.00",
        spent_pct="76.50",
        status="ok",
        notes=None,
        created_at=now,
        updated_at=now,
    )
    return MonthlyReportData(
        user_name="Jesús Millán",
        user_email="jesus@pag.ar",
        year=2026,
        month=12,
        view_mode="accrual",
        generated_at=now,
        totals=DashboardTotals(
            total_equivalent_ars="153000.00",
            ars_only_expenses_ars="0.00",
            usd_capital_usd="100.00",
            usd_taxes_ars="53000.00",
            usd_equivalent_ars="153000.00",
            expense_count=1,
        ),
        previous_comparison=PreviousPeriodComparison(
            previous_total_equivalent_ars="100000.00",
            delta_ars="53000.00",
            delta_percentage="53.00",
            until_day=15,
        ),
        balance=MonthlyBalanceSummary(
            total_income_ars="500000.00",
            total_expenses_ars="153000.00",
            net_balance_ars="347000.00",
            savings_rate_pct="69.40",
            income_count=1,
        ),
        by_category=[
            CategoryBreakdownItem(
                category_id=cat.id,
                category_name="Alimentación",
                color_token="category-1",
                total_ars="153000.00",
                percentage="100.00",
                expense_count=1,
            )
        ],
        expenses=[(exp_usd, date(2026, 12, 10))],
        incomes=[income],
        budgets=[budget],
    )


def test_build_expenses_csv_has_bom_and_separates_usd_taxes() -> None:
    report = _sample_report()
    exp, eff_date = report.expenses[0]
    card_id = uuid4()
    exp.card_id = card_id
    raw = build_expenses_csv(
        [(exp, eff_date)],
        view_mode="accrual",
        card_names={card_id: "Visa Galicia"},
    )
    assert raw.startswith(b"\xef\xbb\xbf")

    decoded = raw.decode("utf-8-sig")
    rows = list(csv.DictReader(io.StringIO(decoded), delimiter=";"))
    assert len(rows) == 1
    row = rows[0]
    assert row["fecha_gasto"] == "10/12/2026"
    assert row["tipo"] == "Gasto"
    assert row["medio_pago"] == "Tarjeta de crédito"
    assert row["origen_usd"] == "Servicio digital exterior"
    assert row["liquidacion_usd"] == "Dólar tarjeta"
    assert row["cotizacion_base"] == "1000,0000"
    assert row["tarjeta"] == "Visa Galicia"
    assert row["moneda"] == "USD"
    assert row["monto_original"] == "100,00"
    assert row["base_ars"] == "100000,00"
    assert row["impuestos_ars"] == "53000,00"
    assert row["total_ars"] == "153000,00"
    assert row["notas"] == "'=SUM(1,2)"

    raw_formula = build_expenses_csv(
        [(exp, eff_date)],
        view_mode="accrual",
        card_names={card_id: "=BAD"},
    )
    rows_formula = list(
        csv.DictReader(io.StringIO(raw_formula.decode("utf-8-sig")), delimiter=";")
    )
    assert rows_formula[0]["tarjeta"] == "'=BAD"


def test_build_monthly_excel_has_four_sheets_and_values() -> None:
    report = _sample_report()
    raw = build_monthly_excel(report)
    wb = load_workbook(io.BytesIO(raw))
    assert wb.sheetnames == ["Resumen", "Gastos", "Ingresos", "Presupuestos"]
    assert wb["Gastos"].max_row == 2
    assert wb["Ingresos"].max_row == 2
    assert wb["Presupuestos"].max_row == 2
    assert wb["Gastos"].cell(row=2, column=16).value == "'=SUM(1,2)"
    labels = [row[0].value for row in wb["Resumen"].iter_rows(max_col=1)]
    assert "Total mes anterior hasta el día 15 (ARS)" in labels


def test_build_monthly_pdf_is_valid_and_latin1_safe() -> None:
    report = _sample_report()
    raw = build_monthly_pdf(report)
    assert raw.startswith(b"%PDF-")
    assert len(raw) > 1000
