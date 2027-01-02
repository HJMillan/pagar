import csv
import io
import re
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import NamedTuple
from uuid import UUID, uuid4

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError, ErrorCode
from app.core.money import (
    MAX_EXCHANGE_RATE,
    MAX_MONEY_AMOUNT,
    MONEY_QUANT,
    RATE_QUANT,
    format_decimal_str,
    round_money,
    round_rate,
    signed_expense_value,
)
from app.models.expense import Expense, ExpenseCharge, ExpenseTag
from app.repositories.card_repository import CardRepository
from app.repositories.card_statement_repository import StatementPeriod
from app.repositories.category_repository import CategoryRepository
from app.repositories.charge_rule_repository import ChargeRuleRepository
from app.repositories.exchange_rate_repository import ExchangeRateRepository
from app.repositories.expense_repository import ExpenseRepository
from app.repositories.tag_repository import TagRepository
from app.repositories.user_repository import UserRepository
from app.schemas.csv_import import CsvImportResponse, CsvRowError
from app.schemas.expense import MAX_NOTES_LENGTH
from app.services.card_calculator import compute_due_date, resolve_statement_period
from app.services.card_statement_service import CardStatementService
from app.services.csv_format import (
    CSV_DELIMITER,
    CSV_HEADERS,
    ENTRY_TYPE_LABELS,
    NO_CATEGORY,
    ORIGIN_LABELS,
    PAYMENT_LABELS,
    SETTLEMENT_LABELS,
    STATUS_LABELS,
    TAG_SEPARATOR,
    find_code,
    find_header,
    format_csv_decimal,
    normalize_text,
    restore_csv_cell,
)
from app.services.expense_service import build_expense_details
from app.services.tax_calculator import calculate_expense_taxes

VALID_CURRENCIES = frozenset({"ARS", "USD"})


@dataclass(frozen=True)
class ParsedCsvRow:
    row_number: int
    expense_date: date
    concept: str
    amount: Decimal
    currency: str
    payment_method: str
    category_name: str | None
    tag_names: list[str]
    card_name: str | None
    expense_origin: str | None
    usd_settlement: str | None
    manual_exchange_rate: Decimal | None
    notes: str | None
    entry_type: str = "expense"
    charges_ars: Decimal | None = None


class ParsedCsv(NamedTuple):
    rows: list[ParsedCsvRow]
    errors: list[CsvRowError]
    headers: dict[str, str]
    """The name that the file gives to each column."""


def build_template_csv() -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter=CSV_DELIMITER)
    writer.writerow(CSV_HEADERS.values())
    writer.writerow(
        [
            "15/12/2026",
            "Supermercado Día",
            "12500,50",
            "ARS",
            PAYMENT_LABELS["debit"],
            "Alimentación",
            "Mensual",
            "",
            "",
            "",
            "",
            "Ejemplo en pesos",
        ]
    )
    writer.writerow(
        [
            "16/12/2026",
            "Steam",
            "100,00",
            "USD",
            PAYMENT_LABELS["debit"],
            "Entretenimiento",
            "",
            "",
            ORIGIN_LABELS["foreign_digital_service"],
            SETTLEMENT_LABELS["own_usd"],
            "1000,0000",
            "Ejemplo en dólares con cotización manual",
        ]
    )
    return buffer.getvalue()


_DATE_AR_RE = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{4})", re.ASCII)


def _parse_date(raw: str) -> date:
    """Read DD/MM/YYYY, or YYYY-MM-DD. Raise ValueError otherwise."""
    match = _DATE_AR_RE.fullmatch(raw)
    if match:
        day, month, year = map(int, match.groups())
        return date(year, month, day)
    return date.fromisoformat(raw)


# "1234", "1234,56", "1.234.567" and "1.234,56", or "1234.56" with a decimal point.
_NUMBER_RE = re.compile(r"(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,\d+)?|\d+\.\d+", re.ASCII)
# "1.234" could be 1234 or 1,23: guessing wrong is a 1000x error.
_AMBIGUOUS_NUMBER_RE = re.compile(r"([1-9]\d{0,2})[.,](\d{3})", re.ASCII)


def _parse_decimal(
    raw: str,
    *,
    max_value: Decimal,
    quant: Decimal,
    invalid_reason: str,
    min_value: Decimal | None = None,
) -> Decimal:
    """Return the rounded number, or raise ValueError with the reason to show in that row.

    It must be positive unless `min_value` says otherwise.
    """
    ambiguous = _AMBIGUOUS_NUMBER_RE.fullmatch(raw)
    if ambiguous:
        whole, rest = ambiguous.groups()
        raise ValueError(
            f"«{raw}» es ambiguo: escribí {whole}{rest} si son miles "
            f"o {whole},{rest}0 si son decimales."
        )
    if not _NUMBER_RE.fullmatch(raw):
        raise ValueError(invalid_reason)
    if "," in raw or raw.count(".") > 1:
        raw = raw.replace(".", "").replace(",", ".")
    value = Decimal(raw)
    if value < (quant if min_value is None else min_value) or value > max_value:
        raise ValueError(invalid_reason)
    return value.quantize(quant, rounding=ROUND_HALF_UP)


@contextmanager
def _unreadable_csv_as_app_error() -> Iterator[None]:
    try:
        yield
    except csv.Error as exc:
        raise AppError(
            code=ErrorCode.CSV_INVALID_FORMAT,
            message="No se pudo leer el archivo. Revisá que sea un CSV como la plantilla.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        ) from exc


def _decode_csv(raw_bytes: bytes, *, max_file_bytes: int) -> str:
    if len(raw_bytes) > max_file_bytes:
        raise AppError(
            code=ErrorCode.CSV_INVALID_FORMAT,
            message=f"El archivo supera el tamaño máximo permitido ({max_file_bytes} bytes).",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    try:
        text_content = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise AppError(
            code=ErrorCode.CSV_INVALID_FORMAT,
            message="El archivo debe estar codificado en UTF-8.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        ) from exc

    if "\x00" in text_content:
        raise AppError(
            code=ErrorCode.CSV_INVALID_FORMAT,
            message="El archivo tiene caracteres no válidos. Guardalo como CSV en UTF-8.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    return text_content


def _read_export_columns(
    row: dict[str, str], row_number: int, headers: dict[str, str]
) -> tuple[str | None, Decimal | None, list[CsvRowError]]:
    """Return the type and the taxes, which only come in a file that the app exported."""
    errors: list[CsvRowError] = []
    entry_type = find_code(row.get("entry_type", "") or "expense", ENTRY_TYPE_LABELS)
    if entry_type is None:
        errors.append(
            CsvRowError(
                row=row_number,
                column=headers["entry_type"],
                reason=f"Debe ser {' o '.join(ENTRY_TYPE_LABELS.values())}.",
            )
        )

    if find_code(row.get("status", ""), STATUS_LABELS) == "cancelled":
        errors.append(
            CsvRowError(
                row=row_number,
                column=headers["status"],
                reason="Es una cuota anulada y volvería a sumar. Quitá la fila del archivo.",
            )
        )

    raw_charges = row.get("charges_ars", "")
    charges_ars: Decimal | None = None
    if raw_charges:
        try:
            charges_ars = _parse_decimal(
                raw_charges,
                min_value=Decimal("0"),
                max_value=MAX_MONEY_AMOUNT,
                quant=MONEY_QUANT,
                invalid_reason="Si se indica, debe ser un decimal desde 0.",
            )
        except ValueError as exc:
            errors.append(
                CsvRowError(row=row_number, column=headers["charges_ars"], reason=str(exc))
            )

    return entry_type, charges_ars, errors


@_unreadable_csv_as_app_error()
def parse_and_validate_csv_rows(
    raw_bytes: bytes,
    *,
    max_file_bytes: int,
    max_rows: int,
) -> ParsedCsv:
    text_content = _decode_csv(raw_bytes, max_file_bytes=max_file_bytes)
    header_line = text_content.partition("\n")[0]
    delimiter = ";" if header_line.count(";") > header_line.count(",") else ","
    reader = csv.DictReader(io.StringIO(text_content), delimiter=delimiter)
    if not reader.fieldnames:
        raise AppError(
            code=ErrorCode.CSV_INVALID_FORMAT,
            message="El archivo CSV está vacío o no tiene encabezados.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    columns = {name: find_header(name) for name in reader.fieldnames}
    headers = {column: name.strip() for name, column in columns.items() if column is not None}
    missing = [header for column, header in CSV_HEADERS.items() if column not in headers]
    if missing:
        raise AppError(
            code=ErrorCode.CSV_INVALID_FORMAT,
            message=f"Faltan columnas requeridas en el CSV: {', '.join(missing)}.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            details={"missing_columns": missing},
        )

    parsed_rows: list[ParsedCsvRow] = []
    errors: list[CsvRowError] = []
    row_count = 0

    for idx, raw in enumerate(reader, start=2):
        row_count += 1
        if row_count > max_rows:
            raise AppError(
                code=ErrorCode.CSV_INVALID_FORMAT,
                message=f"El archivo supera el máximo permitido de {max_rows} filas.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        row = {
            column: restore_csv_cell(cell.strip()) if isinstance(cell, str) else ""
            for name, cell in raw.items()
            if (column := columns.get(name)) is not None
        }
        row_errors_before = len(errors)

        # DictReader keeps the cells beyond the last header under None.
        if None in raw:
            errors.append(
                CsvRowError(
                    row=idx,
                    column=reader.fieldnames[-1].strip(),
                    reason=(
                        "La fila tiene más celdas que columnas. Si un texto o un número lleva "
                        f"{'punto y coma' if delimiter == ';' else 'coma'}, ponelo entre comillas."
                    ),
                )
            )

        raw_date = row.get("expense_date", "")
        parsed_date: date | None = None
        try:
            parsed_date = _parse_date(raw_date)
        except ValueError:
            errors.append(
                CsvRowError(
                    row=idx,
                    column=headers["expense_date"],
                    reason="Fecha inválida. Usá DD/MM/AAAA.",
                )
            )

        concept = row.get("concept", "")
        if not concept or len(concept) > 160:
            errors.append(
                CsvRowError(
                    row=idx,
                    column=headers["concept"],
                    reason="Es obligatorio y debe tener hasta 160 caracteres.",
                )
            )

        parsed_amount: Decimal | None = None
        try:
            parsed_amount = _parse_decimal(
                row.get("amount", ""),
                max_value=MAX_MONEY_AMOUNT,
                quant=MONEY_QUANT,
                invalid_reason="Debe ser un decimal positivo.",
            )
        except ValueError as exc:
            errors.append(CsvRowError(row=idx, column=headers["amount"], reason=str(exc)))

        currency = row.get("currency", "").upper()
        if currency not in VALID_CURRENCIES:
            errors.append(
                CsvRowError(
                    row=idx,
                    column=headers["currency"],
                    reason="Debe ser ARS o USD.",
                )
            )

        payment_method = find_code(row.get("payment_method", ""), PAYMENT_LABELS)
        if payment_method is None:
            errors.append(
                CsvRowError(
                    row=idx,
                    column=headers["payment_method"],
                    reason=f"Valores válidos: {', '.join(PAYMENT_LABELS.values())}.",
                )
            )

        card_name = row.get("card_name", "") or None
        if payment_method == "credit_card" and not card_name:
            errors.append(
                CsvRowError(
                    row=idx,
                    column=headers["card_name"],
                    reason="Es obligatoria cuando el medio de pago es tarjeta de crédito.",
                )
            )

        raw_origin = row.get("expense_origin", "")
        raw_settlement = row.get("usd_settlement", "")
        expense_origin = find_code(raw_origin, ORIGIN_LABELS)
        usd_settlement = find_code(raw_settlement, SETTLEMENT_LABELS)
        if currency == "USD":
            if expense_origin is None:
                errors.append(
                    CsvRowError(
                        row=idx,
                        column=headers["expense_origin"],
                        reason=f"Para USD debe ser: {', '.join(ORIGIN_LABELS.values())}.",
                    )
                )
            if usd_settlement is None:
                errors.append(
                    CsvRowError(
                        row=idx,
                        column=headers["usd_settlement"],
                        reason=f"Para USD debe ser: {', '.join(SETTLEMENT_LABELS.values())}.",
                    )
                )
        elif currency == "ARS" and (raw_origin or raw_settlement):
            errors.append(
                CsvRowError(
                    row=idx,
                    column=headers["expense_origin"],
                    reason="Los gastos en ARS no deben incluir origen ni liquidación USD.",
                )
            )

        raw_manual_rate = row.get("manual_exchange_rate", "")
        parsed_manual_rate: Decimal | None = None
        if raw_manual_rate:
            try:
                parsed_manual_rate = _parse_decimal(
                    raw_manual_rate,
                    max_value=MAX_EXCHANGE_RATE,
                    quant=RATE_QUANT,
                    invalid_reason="Si se indica, debe ser un decimal positivo.",
                )
            except ValueError as exc:
                errors.append(
                    CsvRowError(row=idx, column=headers["manual_exchange_rate"], reason=str(exc))
                )

        entry_type, charges_ars, export_errors = _read_export_columns(row, idx, headers)
        errors += export_errors

        notes = row.get("notes", "") or None
        if notes is not None and len(notes) > MAX_NOTES_LENGTH:
            errors.append(
                CsvRowError(
                    row=idx,
                    column=headers["notes"],
                    reason=f"Las notas no pueden superar {MAX_NOTES_LENGTH} caracteres.",
                )
            )

        raw_tags = row.get("tag_names", "")
        tag_names = [t.strip() for t in raw_tags.split(TAG_SEPARATOR) if t.strip()]

        if (
            len(errors) == row_errors_before
            and parsed_date is not None
            and parsed_amount is not None
            and payment_method is not None
            and entry_type is not None
        ):
            parsed_rows.append(
                ParsedCsvRow(
                    row_number=idx,
                    expense_date=parsed_date,
                    concept=concept,
                    amount=parsed_amount,
                    currency=currency,
                    payment_method=payment_method,
                    category_name=row.get("category_name", "") or None,
                    tag_names=tag_names,
                    card_name=card_name,
                    expense_origin=expense_origin,
                    usd_settlement=usd_settlement,
                    manual_exchange_rate=parsed_manual_rate,
                    notes=notes,
                    entry_type=entry_type,
                    charges_ars=charges_ars,
                )
            )

    if row_count == 0:
        raise AppError(
            code=ErrorCode.CSV_INVALID_FORMAT,
            message="El archivo CSV no contiene filas de gastos.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    return ParsedCsv(parsed_rows, errors, headers)


class CsvImportService:
    def __init__(self, db: AsyncSession, settings: Settings) -> None:
        self._db = db
        self._settings = settings
        self._categories = CategoryRepository(db)
        self._tags = TagRepository(db)
        self._cards = CardRepository(db)
        self._charge_rules = ChargeRuleRepository(db)
        self._exchange_rates = ExchangeRateRepository(db)
        self._users = UserRepository(db)
        self._expenses = ExpenseRepository(db)
        self._statements = CardStatementService(db)

    async def import_csv(self, user_id: UUID, raw_bytes: bytes) -> CsvImportResponse:
        parsed_rows, errors, headers = parse_and_validate_csv_rows(
            raw_bytes,
            max_file_bytes=self._settings.csv_max_file_bytes,
            max_rows=self._settings.csv_max_rows,
        )
        total_rows = len(parsed_rows) + len({err.row for err in errors})

        categories_by_name = {
            c.name.lower(): c for c in await self._categories.list_by_user(user_id)
        }
        tags_by_name = {t.name.lower(): t for t in await self._tags.list_by_user(user_id)}
        cards_by_name = {c.name.lower(): c for c in await self._cards.list_by_user(user_id)}
        user_settings = await self._users.get_settings_by_user_id(user_id)
        default_kind = user_settings.default_quote_kind if user_settings else "billete"
        default_side = user_settings.default_rate_side if user_settings else "sell"
        all_rules = await self._charge_rules.list_by_user(user_id)

        rates_by_date = await self._exchange_rates.get_latest_by_date(
            quote_kind=default_kind,
            target_dates={
                item.expense_date
                for item in parsed_rows
                if item.currency == "USD" and item.manual_exchange_rate is None
            },
        )

        # Resolve foreign references & rates BEFORE inserting anything (all-or-nothing).
        resolved_plans: list[dict[str, object]] = []
        for item in parsed_rows:
            row_has_error = False
            category_id: UUID | None = None
            if item.category_name:
                cat = categories_by_name.get(item.category_name.lower())
                if cat is not None:
                    category_id = cat.id
                elif normalize_text(item.category_name) != normalize_text(NO_CATEGORY):
                    errors.append(
                        CsvRowError(
                            row=item.row_number,
                            column=headers["category_name"],
                            reason=f"La categoría '{item.category_name}' no existe.",
                        )
                    )
                    row_has_error = True

            tag_ids: list[UUID] = []
            for t_name in item.tag_names:
                tag = tags_by_name.get(t_name.lower())
                if tag is None:
                    errors.append(
                        CsvRowError(
                            row=item.row_number,
                            column=headers["tag_names"],
                            reason=f"La etiqueta '{t_name}' no existe.",
                        )
                    )
                    row_has_error = True
                else:
                    tag_ids.append(tag.id)

            card = None
            if item.payment_method == "credit_card" and item.card_name:
                card = cards_by_name.get(item.card_name.lower())
                if card is None:
                    errors.append(
                        CsvRowError(
                            row=item.row_number,
                            column=headers["card_name"],
                            reason=f"La tarjeta '{item.card_name}' no existe.",
                        )
                    )
                    row_has_error = True

            exchange_rate: Decimal | None = None
            quote_kind: str | None = None
            rate_side: str | None = None
            rate_source: str | None = None
            rate_date: date | None = None
            is_manual_rate = False

            if item.currency == "USD":
                if item.manual_exchange_rate is not None:
                    exchange_rate = item.manual_exchange_rate
                    rate_source = "manual_user"
                    rate_date = item.expense_date
                    is_manual_rate = True
                else:
                    stored_rate = rates_by_date.get(item.expense_date)
                    if stored_rate is None:
                        errors.append(
                            CsvRowError(
                                row=item.row_number,
                                column=headers["manual_exchange_rate"],
                                reason=(
                                    "No hay cotización BNA disponible para esa fecha; "
                                    f"indicá {headers['manual_exchange_rate']}."
                                ),
                            )
                        )
                        row_has_error = True
                    else:
                        exchange_rate = round_rate(
                            stored_rate.buy if default_side == "buy" else stored_rate.sell
                        )
                        quote_kind = stored_rate.quote_kind
                        rate_side = default_side
                        rate_source = stored_rate.source
                        rate_date = stored_rate.rate_date

            statement_period: StatementPeriod | None = None
            if card is not None:
                try:
                    year, month = resolve_statement_period(item.expense_date, card.closing_day)
                    compute_due_date(year, month, card.closing_day, card.due_day)
                    statement_period = StatementPeriod(card.id, year, month)
                except AppError as exc:
                    errors.append(
                        CsvRowError(
                            row=item.row_number, column=headers["expense_date"], reason=exc.message
                        )
                    )
                    row_has_error = True

            if not row_has_error:
                try:
                    calc = calculate_expense_taxes(
                        amount=item.amount,
                        currency=item.currency,
                        expense_date=item.expense_date,
                        rules=all_rules,
                        exchange_rate=exchange_rate,
                        expense_origin=item.expense_origin,
                        usd_settlement=item.usd_settlement,
                        enabled_rule_ids=set() if item.charges_ars == 0 else None,
                    )
                except AppError as exc:
                    errors.append(
                        CsvRowError(
                            row=item.row_number, column=headers["amount"], reason=exc.message
                        )
                    )
                    continue
                if item.charges_ars is not None and item.charges_ars != calc.charges_ars:
                    errors.append(
                        CsvRowError(
                            row=item.row_number,
                            column=headers["charges_ars"],
                            reason=(
                                f"Con tus reglas de hoy los impuestos son "
                                f"{format_csv_decimal(calc.charges_ars)}. "
                                "Dejá la celda vacía para usar ese valor."
                            ),
                        )
                    )
                    continue
                resolved_plans.append(
                    {
                        "row": item,
                        "category_id": category_id,
                        "tag_ids": list(dict.fromkeys(tag_ids)),
                        "card": card,
                        "statement_period": statement_period,
                        "calc": calc,
                        "exchange_rate": exchange_rate,
                        "quote_kind": quote_kind,
                        "rate_side": rate_side,
                        "rate_source": rate_source,
                        "rate_date": rate_date,
                        "is_manual_rate": is_manual_rate,
                    }
                )

        if errors:
            raise AppError(
                code=ErrorCode.CSV_VALIDATION_FAILED,
                message="El archivo contiene errores. No se importó ningún gasto.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                details={
                    "total_rows": total_rows,
                    "errors": [err.model_dump() for err in sorted(errors, key=lambda e: e.row)],
                },
            )

        total_imported_ars = Decimal("0.00")

        expenses: list[Expense] = []
        tags: list[ExpenseTag] = []
        charges: list[ExpenseCharge] = []

        try:
            statements = await self._statements.get_or_create_statements(
                user_id=user_id,
                cards_by_period={
                    plan["statement_period"]: plan["card"]  # type: ignore[misc]
                    for plan in resolved_plans
                    if plan["card"] is not None
                },
            )
            for plan in resolved_plans:
                item = plan["row"]  # type: ignore[assignment]
                card = plan["card"]  # type: ignore[assignment]
                statement_id: UUID | None = None
                if card is not None:
                    statement_id = statements[plan["statement_period"]].id  # type: ignore[index]

                calc = plan["calc"]  # type: ignore[assignment]
                initial_status = (
                    "pending_confirmation"
                    if item.currency == "USD" and item.payment_method == "credit_card"  # type: ignore[attr-defined]
                    else "confirmed"
                )
                expense = Expense(
                    id=uuid4(),
                    user_id=user_id,
                    category_id=plan["category_id"],  # type: ignore[arg-type]
                    card_id=card.id if card is not None else None,  # type: ignore[attr-defined]
                    statement_id=statement_id,
                    concept=item.concept,  # type: ignore[attr-defined]
                    amount=calc.amount,
                    currency=item.currency,  # type: ignore[attr-defined]
                    payment_method=item.payment_method,  # type: ignore[attr-defined]
                    expense_origin=item.expense_origin,  # type: ignore[attr-defined]
                    usd_settlement=item.usd_settlement,  # type: ignore[attr-defined]
                    expense_date=item.expense_date,  # type: ignore[attr-defined]
                    exchange_rate=calc.exchange_rate,
                    quote_kind=plan["quote_kind"],  # type: ignore[arg-type]
                    rate_side=plan["rate_side"],  # type: ignore[arg-type]
                    rate_source=plan["rate_source"],  # type: ignore[arg-type]
                    rate_date=plan["rate_date"],  # type: ignore[arg-type]
                    is_manual_rate=bool(plan["is_manual_rate"]),
                    base_amount_ars=calc.base_amount_ars,
                    charges_ars=calc.charges_ars,
                    total_ars=calc.total_ars,
                    status=initial_status,
                    entry_type=item.entry_type,  # type: ignore[attr-defined]
                    notes=item.notes,  # type: ignore[attr-defined]
                )
                expenses.append(expense)
                new_tags, new_charges = build_expense_details(
                    expense.id,
                    tag_ids=plan["tag_ids"],  # type: ignore[arg-type]
                    calc=calc,  # type: ignore[arg-type]
                )
                tags += new_tags
                charges += new_charges
                total_imported_ars += signed_expense_value(
                    calc.total_ars,
                    item.entry_type,  # type: ignore[attr-defined]
                )

            await self._expenses.create_many(expenses, tags=tags, charges=charges)
            await self._db.commit()
        except Exception:
            await self._db.rollback()
            raise

        return CsvImportResponse(
            imported_count=len(resolved_plans),
            total_ars=format_decimal_str(round_money(total_imported_ars), MONEY_QUANT),
        )
