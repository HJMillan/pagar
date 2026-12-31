from decimal import Decimal

import pytest

from app.core.errors import AppError, ErrorCode
from app.services.analytics_service import compute_comparison
from app.services.csv_import_service import build_template_csv, parse_and_validate_csv_rows


def test_template_csv_parses_cleanly() -> None:
    content = build_template_csv().encode("utf-8")
    rows, errors = parse_and_validate_csv_rows(content, max_file_bytes=1024 * 1024, max_rows=100)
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
    rows, errors = parse_and_validate_csv_rows(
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
        "expense_date,concept,amount,currency,payment_method,category_name,"
        "tag_names,card_name,expense_origin,usd_settlement,manual_exchange_rate,notes\n"
    ).encode("utf-8")
    with pytest.raises(AppError) as exc_empty:
        parse_and_validate_csv_rows(header_only, max_file_bytes=1024 * 1024, max_rows=10)
    assert exc_empty.value.code == ErrorCode.CSV_INVALID_FORMAT
    assert exc_empty.value.status_code == 422

    # Streaming cut triggers on row 3 when max_rows=2 even if trailing rows are malformed
    rows_csv = (
        "expense_date,concept,amount,currency,payment_method,category_name,"
        "tag_names,card_name,expense_origin,usd_settlement,manual_exchange_rate,notes\n"
        "2026-12-01,Item 1,100.00,ARS,cash,,,,,,,\n"
        "2026-12-02,Item 2,200.00,ARS,cash,,,,,,,\n"
        "bad-date,Item 3,-1,ARS,cash,,,,,,,\n"
    ).encode("utf-8")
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
    rows, errors = parse_and_validate_csv_rows(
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
