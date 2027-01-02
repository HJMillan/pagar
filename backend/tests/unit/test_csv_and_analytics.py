from datetime import date
from decimal import Decimal

import pytest

from app.core.errors import AppError, ErrorCode
from app.schemas.csv_import import CsvRowError
from app.services.analytics_service import compute_comparison
from app.services.csv_format import restore_csv_cell, sanitize_csv_cell
from app.services.csv_import_service import (
    ParsedCsvRow,
    build_template_csv,
    parse_and_validate_csv_rows,
)


def test_template_csv_parses_cleanly() -> None:
    content = build_template_csv().encode("utf-8")
    rows, errors, _ = parse_and_validate_csv_rows(content, max_file_bytes=1024 * 1024, max_rows=100)
    assert errors == []
    assert len(rows) == 2
    assert rows[0].currency == "ARS"
    assert rows[0].amount == Decimal("12500.50")
    assert rows[1].currency == "USD"
    assert rows[1].manual_exchange_rate == Decimal("1000.0000")


def test_csv_missing_headers_raises_invalid_format() -> None:
    raw = b"expense_date,concept\n2026-12-01,Cafe\n"
    with pytest.raises(AppError) as exc_info:
        parse_and_validate_csv_rows(raw, max_file_bytes=1024 * 1024, max_rows=100)
    assert exc_info.value.code == ErrorCode.CSV_INVALID_FORMAT
    assert exc_info.value.status_code == 422


def test_csv_collects_multiple_row_errors() -> None:
    csv_text = (
        "expense_date,concept,amount,currency,payment_method,category_name,"
        "tag_names,card_name,expense_origin,usd_settlement,manual_exchange_rate,notes\n"
        "bad-date,Cafe,-10,ARS,debit,,,,,,,\n"
        "2026-12-10,Steam,50,USD,credit_card,,,,,,,\n"
    )
    rows, errors, _ = parse_and_validate_csv_rows(
        csv_text.encode("utf-8"), max_file_bytes=1024 * 1024, max_rows=100
    )
    assert rows == []
    error_pairs = {(err.row, err.column) for err in errors}
    assert (2, "expense_date") in error_pairs
    assert (2, "amount") in error_pairs
    assert (3, "card_name") in error_pairs
    assert (3, "expense_origin") in error_pairs
    assert (3, "usd_settlement") in error_pairs


def test_csv_enforces_max_rows_and_file_size() -> None:
    content = build_template_csv().encode("utf-8")
    with pytest.raises(AppError) as exc_rows:
        parse_and_validate_csv_rows(content, max_file_bytes=1024 * 1024, max_rows=1)
    assert exc_rows.value.code == ErrorCode.CSV_INVALID_FORMAT

    with pytest.raises(AppError) as exc_size:
        parse_and_validate_csv_rows(content, max_file_bytes=10, max_rows=100)
    assert exc_size.value.code == ErrorCode.CSV_INVALID_FORMAT


def test_csv_empty_body_and_streaming_max_rows_cut() -> None:
    header_only = (
        b"expense_date,concept,amount,currency,payment_method,category_name,"
        b"tag_names,card_name,expense_origin,usd_settlement,manual_exchange_rate,notes\n"
    )
    with pytest.raises(AppError) as exc_empty:
        parse_and_validate_csv_rows(header_only, max_file_bytes=1024 * 1024, max_rows=10)
    assert exc_empty.value.code == ErrorCode.CSV_INVALID_FORMAT
    assert exc_empty.value.status_code == 422

    # Streaming cut triggers on row 3 when max_rows=2 even if trailing rows are malformed
    rows_csv = (
        b"expense_date,concept,amount,currency,payment_method,category_name,"
        b"tag_names,card_name,expense_origin,usd_settlement,manual_exchange_rate,notes\n"
        b"2026-12-01,Item 1,100.00,ARS,cash,,,,,,,\n"
        b"2026-12-02,Item 2,200.00,ARS,cash,,,,,,,\n"
        b"bad-date,Item 3,-1,ARS,cash,,,,,,,\n"
    )
    with pytest.raises(AppError) as exc_limit:
        parse_and_validate_csv_rows(rows_csv, max_file_bytes=1024 * 1024, max_rows=2)
    assert exc_limit.value.code == ErrorCode.CSV_INVALID_FORMAT
    assert exc_limit.value.status_code == 422


def test_csv_rejects_non_finite_out_of_range_and_long_notes() -> None:
    long_notes = "x" * 1001
    csv_text = (
        "expense_date,concept,amount,currency,payment_method,category_name,"
        "tag_names,card_name,expense_origin,usd_settlement,manual_exchange_rate,notes\n"
        f"2026-12-01,Inf,Infinity,ARS,cash,,,,,,,{long_notes}\n"
        "2026-12-02,NaN,NaN,ARS,cash,,,,,,,\n"
        "2026-12-03,Huge,99999999999999.00,ARS,cash,,,,,,,\n"
    )
    rows, errors, _ = parse_and_validate_csv_rows(
        csv_text.encode("utf-8"), max_file_bytes=1024 * 1024, max_rows=100
    )
    assert rows == []
    pairs = {(err.row, err.column) for err in errors}
    assert (2, "amount") in pairs
    assert (2, "notes") in pairs
    assert (3, "amount") in pairs
    assert (4, "amount") in pairs


def test_compute_comparison_decimal_precision() -> None:
    comp = compute_comparison(Decimal("115.00"), Decimal("100.00"))
    assert comp.delta_ars == "15.00"
    assert comp.delta_percentage == "15.00"

    comp_zero = compute_comparison(Decimal("500.00"), Decimal("0.00"))
    assert comp_zero.delta_ars == "500.00"
    assert comp_zero.delta_percentage is None


CSV_HEADER = (
    "expense_date,concept,amount,currency,payment_method,category_name,"
    "tag_names,card_name,expense_origin,usd_settlement,manual_exchange_rate,notes\n"
)


def _parse(
    rows: str, *, header: str = CSV_HEADER
) -> tuple[list[ParsedCsvRow], list[CsvRowError]]:
    parsed = parse_and_validate_csv_rows(
        (header + rows).encode("utf-8"), max_file_bytes=1024 * 1024, max_rows=100
    )
    return parsed.rows, parsed.errors


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("12500.50", "12500.50"),
        ("1234,5", "1234.50"),
        ("1.234,56", "1234.56"),
        ("1.234.567", "1234567.00"),
        ("1.234.567,89", "1234567.89"),
        ("1234", "1234.00"),
        ("0.125", "0.13"),
    ],
)
def test_csv_reads_argentine_and_plain_amounts(raw: str, expected: str) -> None:
    rows, errors = _parse(f'2026-12-10,Cafe,"{raw}",ARS,debit,,,,,,,\n')
    assert errors == []
    assert rows[0].amount == Decimal(expected)


@pytest.mark.parametrize("raw", ["1.234", "1,234", "999.999"])
def test_csv_rejects_amounts_that_could_be_a_thousand_times_smaller(raw: str) -> None:
    rows, errors = _parse(f'2026-12-10,Cafe,"{raw}",ARS,debit,,,,,,,\n')
    assert rows == []
    assert [(err.row, err.column) for err in errors] == [(2, "amount")]
    assert raw in errors[0].reason
    assert raw.replace(".", "").replace(",", "") in errors[0].reason


@pytest.mark.parametrize("raw", ["1,234.56", "1e3", "1_000", "0.001", "1.23.456", "$ 10"])
def test_csv_rejects_amounts_it_cannot_read(raw: str) -> None:
    rows, errors = _parse(f'2026-12-10,Cafe,"{raw}",ARS,debit,,,,,,,\n')
    assert rows == []
    assert [err.column for err in errors] == ["amount"]


def test_csv_rate_follows_the_same_number_rules() -> None:
    usd = "2026-12-10,Steam,10,USD,debit,,,,exempt,own_usd"
    rows, errors = _parse(f'{usd},"1.500,25",\n{usd},1.500,\n{usd},1500.1234,\n')
    assert [row.manual_exchange_rate for row in rows] == [
        Decimal("1500.2500"),
        Decimal("1500.1234"),
    ]
    assert [(err.row, err.column) for err in errors] == [(3, "manual_exchange_rate")]


def test_csv_reports_cells_beyond_the_last_column() -> None:
    rows, errors = _parse("2026-12-10,Cafe,10,ARS,debit,,,,,,,con leche, grande\n")
    assert rows == []
    assert [(err.row, err.column) for err in errors] == [(2, "notes")]


@pytest.mark.parametrize("notes", ["a\x00b", "x" * 140_000])
def test_csv_unreadable_file_is_a_format_error(notes: str) -> None:
    with pytest.raises(AppError) as exc_info:
        _parse(f"2026-12-10,Cafe,10,ARS,debit,,,,,,,{notes}\n")
    assert exc_info.value.code == ErrorCode.CSV_INVALID_FORMAT


AR_HEADER = (
    "Fecha gasto;Concepto;Monto original;Moneda;Medio pago;Categoría;Etiquetas;Tarjeta;"
    "Origen USD;Liquidación USD;Cotización base;Notas;tipo;estado;impuestos_ars\n"
)


@pytest.mark.parametrize("raw", ["05/01/2027", "5/1/2027", "2027-01-05"])
def test_csv_reads_the_argentine_format(raw: str) -> None:
    rows, errors = _parse(
        f"{raw};Steam;12,50;usd;debito;;Mensual | Viajes;;Servicio digital exterior;"
        "dólares propios;1.000,5000;;Reintegro;Confirmado;0,00\n",
        header=AR_HEADER,
    )
    assert errors == []
    row = rows[0]
    assert (row.expense_date, row.amount) == (date(2027, 1, 5), Decimal("12.50"))
    assert (row.currency, row.payment_method, row.entry_type) == ("USD", "debit", "refund")
    assert (row.expense_origin, row.usd_settlement) == ("foreign_digital_service", "own_usd")
    assert row.manual_exchange_rate == Decimal("1000.5")
    assert (row.charges_ars, row.tag_names) == (Decimal("0.00"), ["Mensual", "Viajes"])


def test_csv_errors_name_the_columns_as_the_file_does() -> None:
    rows, errors = _parse(
        "31/02/2027;Café;10;ARS;cheque;;;;;;;;Préstamo;;\n"
        "05/01/2027;Notebook (2/12);10;ARS;Tarjeta de crédito;;;;;;;;Gasto;Anulado;-1\n"
        "05/01/2027;Café;10;ARS;Efectivo;;;;;;;con leche;;;;grande\n",
        header=AR_HEADER,
    )
    assert rows == []
    assert [(err.row, err.column) for err in errors] == [
        (2, "Fecha gasto"),
        (2, "Medio pago"),
        (2, "tipo"),
        (3, "Tarjeta"),
        (3, "estado"),
        (3, "impuestos_ars"),
        (4, "impuestos_ars"),
    ]
    assert "DD/MM/AAAA" in errors[0].reason
    assert "Débito" in errors[1].reason
    assert "punto y coma" in errors[-1].reason


@pytest.mark.parametrize("text", ["=SUM(1,2)", "-100", "@casa", "'comillas'", "Café", ""])
def test_csv_import_undoes_the_formula_protection(text: str) -> None:
    assert restore_csv_cell(sanitize_csv_cell(text)) == text
