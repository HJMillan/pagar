import csv
import io
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from fpdf import FPDF
from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter

from app.core.money import (
    MONEY_QUANT,
    RATE_QUANT,
    format_decimal_str,
)
from app.models.expense import Expense
from app.schemas.analytics import (
    CategoryBreakdownItem,
    DashboardTotals,
    MonthlyBalanceSummary,
    PreviousPeriodComparison,
    ViewMode,
)
from app.schemas.budget import BudgetStatusResponse
from app.schemas.income import IncomeResponse

_FORMULA_PREFIXES = ("=", "+", "-", "@", "|")

_VIEW_MODE_LABELS = {
    "accrual": "Devengado",
    "cash": "Caja",
}

_PAYMENT_LABELS = {
    "cash": "Efectivo",
    "debit": "Debito",
    "transfer_wallet": "Transferencia / Billetera",
    "credit_card": "Tarjeta de credito",
}

_ORIGIN_LABELS = {
    "local_usd": "USD local",
    "foreign_goods_travel": "Bienes/viajes exterior",
    "foreign_digital_service": "Servicio digital exterior",
    "exempt": "Exento legal",
}

_SETTLEMENT_LABELS = {
    "own_usd": "Dolares propios",
    "ars_card": "Dolar tarjeta",
}

_STATUS_LABELS = {
    "scheduled": "Programada",
    "pending_confirmation": "Estimado",
    "confirmed": "Confirmado",
    "paid": "Pagado",
    "cancelled": "Anulado",
}

_BUDGET_STATUS_LABELS = {
    "ok": "En regla",
    "warning": "Alerta",
    "exceeded": "Excedido",
}

_INCOME_SOURCE_LABELS = {
    "salary": "Sueldo",
    "freelance": "Freelance",
    "investment": "Inversiones",
    "rental": "Alquiler",
    "gift": "Regalo",
    "other": "Otros",
}

_PDF_CHAR_REPLACEMENTS = {
    "\u2014": "-",
    "\u2013": "-",
    "\u2022": "-",
    "\u00b7": "-",
    "\u201c": '"',
    "\u201d": '"',
    "\u2018": "'",
    "\u2019": "'",
    "\u2026": "...",
}


@dataclass(frozen=True)
class MonthlyReportData:
    user_name: str
    user_email: str
    year: int
    month: int
    view_mode: ViewMode
    generated_at: datetime
    totals: DashboardTotals
    previous_comparison: PreviousPeriodComparison
    balance: MonthlyBalanceSummary
    by_category: list[CategoryBreakdownItem]
    expenses: list[tuple[Expense, date]]
    incomes: list[IncomeResponse]
    budgets: list[BudgetStatusResponse]


def sanitize_csv_cell(value: str | None) -> str:
    """Prevent CSV/Excel formula injection on user-supplied text fields."""
    if value is None:
        return ""
    text = str(value)
    stripped = text.lstrip(" \t\r\n")
    if text and (
        text[0] in ("\t", "\r", "\n") or (stripped and stripped[0] in _FORMULA_PREFIXES)
    ):
        return "'" + text
    return text


def _format_ar_decimal(value: Decimal | str | None, *, decimals: int = 2) -> str:
    if value is None:
        return ""
    dec = value if isinstance(value, Decimal) else Decimal(str(value))
    formatted = f"{dec:,.{decimals}f}"
    return formatted.replace(",", "X").replace(".", ",").replace("X", ".")


def _format_ars(value: Decimal | str | None) -> str:
    return f"$ {_format_ar_decimal(value, decimals=2)}"


def _format_usd(value: Decimal | str | None) -> str:
    return f"USD {_format_ar_decimal(value, decimals=2)}"


def _format_date_ar(value: date | None) -> str:
    if value is None:
        return ""
    return value.strftime("%d/%m/%Y")


def _pdf_text(value: str | None) -> str:
    if value is None:
        return ""
    out = str(value)
    for src, dst in _PDF_CHAR_REPLACEMENTS.items():
        out = out.replace(src, dst)
    return out.encode("latin-1", errors="replace").decode("latin-1")


def build_expenses_csv(
    rows: list[tuple[Expense, date]],
    *,
    view_mode: ViewMode,
    card_names: dict[UUID, str] | None = None,
) -> bytes:
    """Build UTF-8 with BOM CSV containing filtered expenses."""
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "fecha_gasto",
            "fecha_imputacion",
            "modo",
            "tipo",
            "concepto",
            "categoria",
            "etiquetas",
            "medio_pago",
            "tarjeta",
            "moneda",
            "monto_original",
            "origen_usd",
            "liquidacion_usd",
            "cotizacion_base",
            "base_ars",
            "impuestos_ars",
            "total_ars",
            "estado",
            "notas",
        ]
    )

    for exp, eff_date in rows:
        category_name = exp.category.name if exp.category is not None else "Sin categoría"
        tags_str = ", ".join(sorted(tag.name for tag in exp.tags))
        card_name = (
            (card_names or {}).get(exp.card_id, "") if exp.card_id is not None else ""
        )
        writer.writerow(
            [
                exp.expense_date.isoformat(),
                eff_date.isoformat(),
                view_mode,
                "Reintegro" if exp.entry_type == "refund" else "Gasto",
                sanitize_csv_cell(exp.concept),
                sanitize_csv_cell(category_name),
                sanitize_csv_cell(tags_str),
                exp.payment_method,
                sanitize_csv_cell(card_name),
                exp.currency,
                format_decimal_str(exp.amount, MONEY_QUANT),
                exp.expense_origin or "",
                exp.usd_settlement or "",
                (
                    format_decimal_str(exp.exchange_rate, RATE_QUANT)
                    if exp.exchange_rate is not None
                    else ""
                ),
                format_decimal_str(exp.base_amount_ars, MONEY_QUANT),
                format_decimal_str(exp.charges_ars, MONEY_QUANT),
                format_decimal_str(exp.total_ars, MONEY_QUANT),
                exp.status,
                sanitize_csv_cell(exp.notes),
            ]
        )

    return buffer.getvalue().encode("utf-8-sig")


def _auto_fit_columns(ws: Any, *, max_width: int = 40) -> None:
    for col_idx in range(1, ws.max_column + 1):
        col_letter = get_column_letter(col_idx)
        max_len = 10
        for row_idx in range(1, ws.max_row + 1):
            cell_val = ws.cell(row=row_idx, column=col_idx).value
            if cell_val is None:
                continue
            length = len(str(cell_val))
            if length > max_len:
                max_len = length
        ws.column_dimensions[col_letter].width = min(max_len + 3, max_width)


def _bold_row(ws: Any, row_idx: int) -> None:
    for cell in ws[row_idx]:
        cell.font = Font(bold=True)


def build_monthly_excel(report: MonthlyReportData) -> bytes:
    """Build multi-sheet Excel (.xlsx) monthly report with openpyxl."""
    wb = Workbook()
    mode_label = _VIEW_MODE_LABELS.get(report.view_mode, report.view_mode)

    # Sheet 1: Resumen
    ws_sum = wb.active
    if ws_sum is None:
        ws_sum = wb.create_sheet("Resumen")
    ws_sum.title = "Resumen"
    ws_sum.append(["pag.ar - Informe mensual", f"{report.month:02d}/{report.year}"])
    _bold_row(ws_sum, 1)
    ws_sum.append(["Usuario", sanitize_csv_cell(f"{report.user_name} ({report.user_email})")])
    ws_sum.append(["Modo de imputación", mode_label])
    ws_sum.append(["Generado", report.generated_at.strftime("%d/%m/%Y %H:%M")])
    ws_sum.append([])

    ws_sum.append(["Indicador", "Valor"])
    _bold_row(ws_sum, ws_sum.max_row)
    ws_sum.append(["Total gastos equiv. (ARS)", _format_ars(report.totals.total_equivalent_ars)])
    ws_sum.append(["Gastos en ARS puros", _format_ars(report.totals.ars_only_expenses_ars)])
    ws_sum.append(["Capital USD (separado)", _format_usd(report.totals.usd_capital_usd)])
    ws_sum.append(["Impuestos sobre USD (ARS)", _format_ars(report.totals.usd_taxes_ars)])
    ws_sum.append(["Equivalente USD en ARS", _format_ars(report.totals.usd_equivalent_ars)])
    ws_sum.append(["Cantidad de gastos", report.totals.expense_count])
    until_day = report.previous_comparison.until_day
    until_label = f" hasta el día {until_day}" if until_day is not None else ""
    ws_sum.append(
        [
            f"Total mes anterior{until_label} (ARS)",
            _format_ars(report.previous_comparison.previous_total_equivalent_ars),
        ]
    )
    ws_sum.append(
        [
            f"Variación mes anterior{until_label} (ARS)",
            _format_ars(report.previous_comparison.delta_ars),
        ]
    )
    ws_sum.append(
        [
            f"Variación mes anterior{until_label} (%)",
            f"{report.previous_comparison.delta_percentage}%"
            if report.previous_comparison.delta_percentage is not None
            else "N/D",
        ]
    )
    ws_sum.append([])
    ws_sum.append(["Balance mensual", "Valor"])
    _bold_row(ws_sum, ws_sum.max_row)
    ws_sum.append(["Ingresos totales (ARS)", _format_ars(report.balance.total_income_ars)])
    ws_sum.append(["Gastos totales (ARS)", _format_ars(report.balance.total_expenses_ars)])
    ws_sum.append(["Balance neto (ARS)", _format_ars(report.balance.net_balance_ars)])
    ws_sum.append(
        [
            "Tasa de ahorro (%)",
            f"{report.balance.savings_rate_pct}%"
            if report.balance.savings_rate_pct is not None
            else "N/D",
        ]
    )
    ws_sum.append([])
    ws_sum.append(["Categoría", "Movimientos", "Total ARS", "Participación (%)"])
    _bold_row(ws_sum, ws_sum.max_row)
    for cat in report.by_category:
        ws_sum.append(
            [
                sanitize_csv_cell(cat.category_name),
                cat.expense_count,
                _format_ars(cat.total_ars),
                f"{cat.percentage}%",
            ]
        )
    _auto_fit_columns(ws_sum)

    # Sheet 2: Gastos
    ws_exp = wb.create_sheet("Gastos")
    ws_exp.append(
        [
            "Fecha gasto",
            "Fecha imputación",
            "Tipo",
            "Concepto",
            "Categoría",
            "Medio de pago",
            "Moneda",
            "Monto original",
            "Origen USD",
            "Liquidación USD",
            "Cotización base",
            "Base ARS",
            "Impuestos ARS",
            "Total ARS",
            "Estado",
            "Notas",
        ]
    )
    _bold_row(ws_exp, 1)
    for exp, eff_date in report.expenses:
        cat_name = exp.category.name if exp.category is not None else "Sin categoría"
        ws_exp.append(
            [
                _format_date_ar(exp.expense_date),
                _format_date_ar(eff_date),
                "Reintegro" if exp.entry_type == "refund" else "Gasto",
                sanitize_csv_cell(exp.concept),
                sanitize_csv_cell(cat_name),
                _PAYMENT_LABELS.get(exp.payment_method, exp.payment_method),
                exp.currency,
                format_decimal_str(exp.amount, MONEY_QUANT),
                _ORIGIN_LABELS.get(exp.expense_origin, "") if exp.expense_origin else "",
                _SETTLEMENT_LABELS.get(exp.usd_settlement, "") if exp.usd_settlement else "",
                (
                    format_decimal_str(exp.exchange_rate, RATE_QUANT)
                    if exp.exchange_rate is not None
                    else ""
                ),
                format_decimal_str(exp.base_amount_ars, MONEY_QUANT),
                format_decimal_str(exp.charges_ars, MONEY_QUANT),
                format_decimal_str(exp.total_ars, MONEY_QUANT),
                _STATUS_LABELS.get(exp.status, exp.status),
                sanitize_csv_cell(exp.notes),
            ]
        )
    _auto_fit_columns(ws_exp)

    # Sheet 3: Ingresos
    ws_inc = wb.create_sheet("Ingresos")
    ws_inc.append(
        [
            "Fecha",
            "Concepto",
            "Tipo",
            "Moneda",
            "Monto original",
            "Cotización base",
            "Equivalente ARS",
            "Notas",
        ]
    )
    _bold_row(ws_inc, 1)
    for inc in report.incomes:
        ws_inc.append(
            [
                _format_date_ar(inc.income_date),
                sanitize_csv_cell(inc.concept),
                _INCOME_SOURCE_LABELS.get(inc.source_type, inc.source_type),
                inc.currency,
                inc.amount,
                inc.exchange_rate or "",
                inc.amount_ars,
                sanitize_csv_cell(inc.notes),
            ]
        )
    _auto_fit_columns(ws_inc)

    # Sheet 4: Presupuestos
    ws_bud = wb.create_sheet("Presupuestos")
    ws_bud.append(
        [
            "Alcance",
            "Límite ARS",
            "Gastado ARS",
            "Disponible ARS",
            "Consumido (%)",
            "Umbral (%)",
            "Estado",
        ]
    )
    _bold_row(ws_bud, 1)
    for bud in report.budgets:
        scope = bud.category.name if bud.category is not None else "Presupuesto general"
        ws_bud.append(
            [
                sanitize_csv_cell(scope),
                bud.limit_ars,
                bud.spent_ars,
                bud.remaining_ars,
                f"{bud.spent_pct}%",
                f"{bud.alert_threshold_pct}%",
                _BUDGET_STATUS_LABELS.get(bud.status, bud.status),
            ]
        )
    _auto_fit_columns(ws_bud)

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def build_monthly_pdf(report: MonthlyReportData) -> bytes:
    """Build executive A4 monthly PDF report with fpdf2 (pure Python, Latin-1 safe)."""
    pdf = FPDF(orientation="P", unit="mm", format="A4")
    pdf.set_margins(14, 14, 14)
    pdf.set_auto_page_break(auto=True, margin=14)
    pdf.add_page()

    mode_label = _VIEW_MODE_LABELS.get(report.view_mode, report.view_mode)
    period_label = f"{report.month:02d}/{report.year}"

    # Header
    pdf.set_font("Helvetica", "B", 18)
    pdf.cell(
        0,
        9,
        _pdf_text(f"pag.ar - Informe mensual {period_label}"),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.set_font("Helvetica", "", 10)
    pdf.set_text_color(90, 90, 90)
    pdf.cell(
        0,
        5,
        _pdf_text(
            f"Usuario: {report.user_name} ({report.user_email}) | Modo: {mode_label} | "
            f"Generado: {report.generated_at.strftime('%d/%m/%Y %H:%M')}"
        ),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.set_text_color(0, 0, 0)
    pdf.ln(5)

    # Section 1: Summary & Balance
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 7, _pdf_text("1. Resumen financiero"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    summary_rows = [
        ("Total gastos equiv. (ARS)", _format_ars(report.totals.total_equivalent_ars)),
        ("Gastos en ARS puros", _format_ars(report.totals.ars_only_expenses_ars)),
        ("Capital USD (separado)", _format_usd(report.totals.usd_capital_usd)),
        ("Impuestos sobre USD (ARS)", _format_ars(report.totals.usd_taxes_ars)),
        ("Ingresos totales (ARS)", _format_ars(report.balance.total_income_ars)),
        ("Balance neto (ARS)", _format_ars(report.balance.net_balance_ars)),
        (
            "Tasa de ahorro",
            f"{report.balance.savings_rate_pct}%"
            if report.balance.savings_rate_pct is not None
            else "N/D",
        ),
        ("Cantidad de gastos", str(report.totals.expense_count)),
    ]
    for label, value in summary_rows:
        pdf.cell(95, 6, _pdf_text(label), border="B")
        pdf.set_font("Helvetica", "B", 10)
        pdf.cell(0, 6, _pdf_text(value), border="B", align="R", new_x="LMARGIN", new_y="NEXT")
        pdf.set_font("Helvetica", "", 10)
    pdf.ln(5)

    # Section 2: Categories
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 7, _pdf_text("2. Distribución por categoría"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "B", 9)
    if not report.by_category:
        pdf.set_font("Helvetica", "", 9)
        pdf.cell(0, 6, _pdf_text("Sin gastos en este período."), new_x="LMARGIN", new_y="NEXT")
    else:
        pdf.cell(85, 6, _pdf_text("Categoría"), border="B")
        pdf.cell(25, 6, _pdf_text("Cant."), border="B", align="R")
        pdf.cell(45, 6, _pdf_text("Total ARS"), border="B", align="R")
        pdf.cell(0, 6, _pdf_text("%"), border="B", align="R", new_x="LMARGIN", new_y="NEXT")
        pdf.set_font("Helvetica", "", 9)
        for cat in report.by_category:
            pdf.cell(85, 5.5, _pdf_text(cat.category_name[:42]), border="B")
            pdf.cell(25, 5.5, str(cat.expense_count), border="B", align="R")
            pdf.cell(45, 5.5, _pdf_text(_format_ars(cat.total_ars)), border="B", align="R")
            pdf.cell(
                0,
                5.5,
                _pdf_text(f"{cat.percentage}%"),
                border="B",
                align="R",
                new_x="LMARGIN",
                new_y="NEXT",
            )
    pdf.ln(5)

    # Section 3: Budgets
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 7, _pdf_text("3. Presupuestos del mes"), new_x="LMARGIN", new_y="NEXT")
    if not report.budgets:
        pdf.set_font("Helvetica", "", 9)
        pdf.cell(0, 6, _pdf_text("Sin presupuestos configurados."), new_x="LMARGIN", new_y="NEXT")
    else:
        pdf.set_font("Helvetica", "B", 9)
        pdf.cell(62, 6, _pdf_text("Alcance"), border="B")
        pdf.cell(34, 6, _pdf_text("Límite ARS"), border="B", align="R")
        pdf.cell(34, 6, _pdf_text("Gastado ARS"), border="B", align="R")
        pdf.cell(22, 6, _pdf_text("%"), border="B", align="R")
        pdf.cell(0, 6, _pdf_text("Estado"), border="B", align="R", new_x="LMARGIN", new_y="NEXT")
        pdf.set_font("Helvetica", "", 9)
        for bud in report.budgets:
            scope = bud.category.name if bud.category is not None else "Presupuesto general"
            pdf.cell(62, 5.5, _pdf_text(scope[:30]), border="B")
            pdf.cell(34, 5.5, _pdf_text(_format_ars(bud.limit_ars)), border="B", align="R")
            pdf.cell(34, 5.5, _pdf_text(_format_ars(bud.spent_ars)), border="B", align="R")
            pdf.cell(22, 5.5, _pdf_text(f"{bud.spent_pct}%"), border="B", align="R")
            pdf.cell(
                0,
                5.5,
                _pdf_text(_BUDGET_STATUS_LABELS.get(bud.status, bud.status)),
                border="B",
                align="R",
                new_x="LMARGIN",
                new_y="NEXT",
            )
    pdf.ln(5)

    # Section 4: Expenses detail
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(
        0,
        7,
        _pdf_text(f"4. Detalle de gastos ({len(report.expenses)})"),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    if not report.expenses:
        pdf.set_font("Helvetica", "", 9)
        pdf.cell(
            0,
            6,
            _pdf_text("No se registran gastos en este período."),
            new_x="LMARGIN",
            new_y="NEXT",
        )
    else:
        pdf.set_font("Helvetica", "B", 8)
        pdf.cell(20, 5.5, _pdf_text("Fecha"), border="B")
        pdf.cell(55, 5.5, _pdf_text("Concepto"), border="B")
        pdf.cell(30, 5.5, _pdf_text("Categoría"), border="B")
        pdf.cell(26, 5.5, _pdf_text("Original"), border="B", align="R")
        pdf.cell(22, 5.5, _pdf_text("Imp. ARS"), border="B", align="R")
        pdf.cell(
            0, 5.5, _pdf_text("Total ARS"), border="B", align="R", new_x="LMARGIN", new_y="NEXT"
        )
        pdf.set_font("Helvetica", "", 8)
        for exp, eff_date in report.expenses:
            cat_name = exp.category.name if exp.category is not None else "-"
            orig = _format_usd(exp.amount) if exp.currency == "USD" else _format_ars(exp.amount)
            label_concept = (
                f"[Reintegro] {exp.concept}" if exp.entry_type == "refund" else exp.concept
            )
            pdf.cell(20, 5, _pdf_text(_format_date_ar(eff_date)), border="B")
            pdf.cell(55, 5, _pdf_text(label_concept[:30]), border="B")
            pdf.cell(30, 5, _pdf_text(cat_name[:17]), border="B")
            pdf.cell(26, 5, _pdf_text(orig), border="B", align="R")
            pdf.cell(22, 5, _pdf_text(_format_ars(exp.charges_ars)), border="B", align="R")
            pdf.cell(
                0,
                5,
                _pdf_text(_format_ars(exp.total_ars)),
                border="B",
                align="R",
                new_x="LMARGIN",
                new_y="NEXT",
            )
    pdf.ln(5)

    # Section 5: Incomes detail
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(
        0,
        7,
        _pdf_text(f"5. Ingresos del mes ({len(report.incomes)})"),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    if not report.incomes:
        pdf.set_font("Helvetica", "", 9)
        pdf.cell(
            0,
            6,
            _pdf_text("No se registran ingresos en este período."),
            new_x="LMARGIN",
            new_y="NEXT",
        )
    else:
        pdf.set_font("Helvetica", "B", 8)
        pdf.cell(22, 5.5, _pdf_text("Fecha"), border="B")
        pdf.cell(68, 5.5, _pdf_text("Concepto"), border="B")
        pdf.cell(30, 5.5, _pdf_text("Tipo"), border="B")
        pdf.cell(30, 5.5, _pdf_text("Original"), border="B", align="R")
        pdf.cell(
            0, 5.5, _pdf_text("Equiv. ARS"), border="B", align="R", new_x="LMARGIN", new_y="NEXT"
        )
        pdf.set_font("Helvetica", "", 8)
        for inc in report.incomes:
            orig = _format_usd(inc.amount) if inc.currency == "USD" else _format_ars(inc.amount)
            src_label = _INCOME_SOURCE_LABELS.get(inc.source_type, inc.source_type)
            pdf.cell(22, 5, _pdf_text(_format_date_ar(inc.income_date)), border="B")
            pdf.cell(68, 5, _pdf_text(inc.concept[:38]), border="B")
            pdf.cell(30, 5, _pdf_text(src_label), border="B")
            pdf.cell(30, 5, _pdf_text(orig), border="B", align="R")
            pdf.cell(
                0,
                5,
                _pdf_text(_format_ars(inc.amount_ars)),
                border="B",
                align="R",
                new_x="LMARGIN",
                new_y="NEXT",
            )

    return bytes(pdf.output())
