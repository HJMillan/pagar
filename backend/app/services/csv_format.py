"""Argentine format shared by the CSV export, its import and the template."""

import unicodedata
from collections.abc import Mapping
from datetime import date
from decimal import Decimal

from app.core.money import MONEY_QUANT, format_decimal_str

CSV_DELIMITER = ";"
TAG_SEPARATOR = "|"
NO_CATEGORY = "Sin categoría"

# Columns to import. The export uses the same names, and the original English ones still work.
CSV_HEADERS: dict[str, str] = {
    "expense_date": "fecha_gasto",
    "concept": "concepto",
    "amount": "monto_original",
    "currency": "moneda",
    "payment_method": "medio_pago",
    "category_name": "categoria",
    "tag_names": "etiquetas",
    "card_name": "tarjeta",
    "expense_origin": "origen_usd",
    "usd_settlement": "liquidacion_usd",
    "manual_exchange_rate": "cotizacion_base",
    "notes": "notas",
}
# Columns of the export that the import also reads when they are there.
CSV_OPTIONAL_HEADERS: dict[str, str] = {
    "entry_type": "tipo",
    "charges_ars": "impuestos_ars",
    "status": "estado",
}

PAYMENT_LABELS = {
    "cash": "Efectivo",
    "debit": "Débito",
    "transfer_wallet": "Transferencia / Billetera",
    "credit_card": "Tarjeta de crédito",
}

ORIGIN_LABELS = {
    "local_usd": "USD local",
    "foreign_goods_travel": "Bienes/viajes exterior",
    "foreign_digital_service": "Servicio digital exterior",
    "foreign_game": "Juegos exterior",
    "exempt": "Exento legal",
}

SETTLEMENT_LABELS = {
    "own_usd": "Dólares propios",
    "ars_card": "Dólar tarjeta",
}

STATUS_LABELS = {
    "scheduled": "Programada",
    "pending_confirmation": "Estimado",
    "confirmed": "Confirmado",
    "paid": "Pagado",
    "cancelled": "Anulado",
}

ENTRY_TYPE_LABELS = {
    "expense": "Gasto",
    "refund": "Reintegro",
}

_FORMULA_PREFIXES = ("=", "+", "-", "@", "|")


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


def restore_csv_cell(cell: str) -> str:
    """Undo `sanitize_csv_cell`."""
    return cell[1:] if cell[:1] == "'" and sanitize_csv_cell(cell[1:]) == cell else cell


def normalize_text(text: str) -> str:
    """Lowercase without accents nor spaces around, to compare what a person typed."""
    decomposed = unicodedata.normalize("NFD", text.strip().casefold())
    return "".join(char for char in decomposed if not unicodedata.combining(char))


def find_header(text: str) -> str | None:
    """Return the column that a header names, either in Spanish or in English."""
    name = normalize_text(text).replace(" ", "_")
    for column, header in (CSV_HEADERS | CSV_OPTIONAL_HEADERS).items():
        if name in (column, header):
            return column
    return None


def find_code(text: str, labels: Mapping[str, str]) -> str | None:
    """Return the code that a cell holds, written as the code itself or as its label."""
    wanted = normalize_text(text)
    for code, label in labels.items():
        if wanted in (code, normalize_text(label)):
            return code
    return None


def format_csv_date(value: date) -> str:
    return value.strftime("%d/%m/%Y")


def format_csv_decimal(value: Decimal, quant: Decimal = MONEY_QUANT) -> str:
    """Decimal comma and no thousands separator, so that a spreadsheet reads a number."""
    return format_decimal_str(value, quant).replace(".", ",")
