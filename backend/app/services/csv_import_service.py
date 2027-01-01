import csv
import io
import re
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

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
)
from app.models.expense import Expense, ExpenseCharge
from app.repositories.card_repository import CardRepository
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
from app.services.tax_calculator import calculate_expense_taxes

CSV_COLUMNS: tuple[str, ...] = (
    "expense_date",
    "concept",
    "amount",
    "currency",
    "payment_method",
    "category_name",
    "tag_names",
    "card_name",
    "expense_origin",
    "usd_settlement",
    "manual_exchange_rate",
    "notes",
)

VALID_CURRENCIES = frozenset({"ARS", "USD"})
VALID_PAYMENT_METHODS = frozenset({"cash", "debit", "transfer_wallet", "credit_card"})
VALID_ORIGINS = frozenset(
    {"local_usd", "foreign_goods_travel", "foreign_digital_service", "exempt"}
)
VALID_SETTLEMENTS = frozenset({"own_usd", "ars_card"})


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


def build_template_csv() -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(CSV_COLUMNS)
    writer.writerow(
        [
            "2026-12-15",
            "Supermercado Día",
            "12500.50",
            "ARS",
            "debit",
            "Alimentación",
            "Mensual",
            "",
            "",
            "",
            "",
            "Ejemplo en ARS",
        ]
    )
    writer.writerow(
        [
            "2026-12-16",
            "Steam",
            "100.00",
            "USD",
            "debit",
            "Entretenimiento",
            "",
            "",
            "foreign_digital_service",
            "own_usd",
            "1000.0000",
            "Ejemplo en USD con cotización manual",
        ]
    )
    return buffer.getvalue()


# "1234", "1234,56", "1.234.567" and "1.234,56", or "1234.56" with a decimal point.
_NUMBER_RE = re.compile(r"(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,\d+)?|\d+\.\d+", re.ASCII)
# "1.234" could be 1234 or 1,23: guessing wrong is a 1000x error.
_AMBIGUOUS_NUMBER_RE = re.compile(r"([1-9]\d{0,2})[.,](\d{3})", re.ASCII)


def _parse_positive_decimal(
    raw: str, *, max_value: Decimal, quant: Decimal, invalid_reason: str
) -> Decimal:
    """Return the rounded number, or raise ValueError with the reason to show in that row."""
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
    if value < quant or value > max_value:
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


@_unreadable_csv_as_app_error()
def parse_and_validate_csv_rows(
    raw_bytes: bytes,
    *,
    max_file_bytes: int,
    max_rows: int,
) -> tuple[list[ParsedCsvRow], list[CsvRowError]]:
    text_content = _decode_csv(raw_bytes, max_file_bytes=max_file_bytes)
    reader = csv.DictReader(io.StringIO(text_content))
    if not reader.fieldnames:
        raise AppError(
            code=ErrorCode.CSV_INVALID_FORMAT,
            message="El archivo CSV está vacío o no tiene encabezados.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    cleaned_headers = tuple(h.strip() for h in reader.fieldnames if h is not None)
    missing = [col for col in CSV_COLUMNS if col not in cleaned_headers]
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
        row = {k.strip(): (v.strip() if isinstance(v, str) else "") for k, v in raw.items() if k}
        row_errors_before = len(errors)

        # DictReader keeps the cells beyond the last header under None.
        if None in raw:
            errors.append(
                CsvRowError(
                    row=idx,
                    column=cleaned_headers[-1],
                    reason=(
                        "La fila tiene más celdas que columnas. Si un texto o un número "
                        "lleva coma, ponelo entre comillas."
                    ),
                )
            )

        raw_date = row.get("expense_date", "")
        parsed_date: date | None = None
        try:
            parsed_date = date.fromisoformat(raw_date)
        except ValueError:
            errors.append(
                CsvRowError(
                    row=idx,
                    column="expense_date",
                    reason="Formato inválido. Usá YYYY-MM-DD.",
                )
            )

        concept = row.get("concept", "")
        if not concept or len(concept) > 160:
            errors.append(
                CsvRowError(
                    row=idx,
                    column="concept",
                    reason="Es obligatorio y debe tener hasta 160 caracteres.",
                )
            )

        parsed_amount: Decimal | None = None
        try:
            parsed_amount = _parse_positive_decimal(
                row.get("amount", ""),
                max_value=MAX_MONEY_AMOUNT,
                quant=MONEY_QUANT,
                invalid_reason="Debe ser un decimal positivo.",
            )
        except ValueError as exc:
            errors.append(CsvRowError(row=idx, column="amount", reason=str(exc)))

        currency = row.get("currency", "").upper()
        if currency not in VALID_CURRENCIES:
            errors.append(
                CsvRowError(
                    row=idx,
                    column="currency",
                    reason="Debe ser ARS o USD.",
                )
            )

        payment_method = row.get("payment_method", "")
        if payment_method not in VALID_PAYMENT_METHODS:
            errors.append(
                CsvRowError(
                    row=idx,
                    column="payment_method",
                    reason="Valores válidos: cash, debit, transfer_wallet, credit_card.",
                )
            )

        card_name = row.get("card_name", "") or None
        if payment_method == "credit_card" and not card_name:
            errors.append(
                CsvRowError(
                    row=idx,
                    column="card_name",
                    reason="Es obligatorio cuando payment_method es credit_card.",
                )
            )

        expense_origin = row.get("expense_origin", "") or None
        usd_settlement = row.get("usd_settlement", "") or None
        if currency == "USD":
            if expense_origin not in VALID_ORIGINS:
                errors.append(
                    CsvRowError(
                        row=idx,
                        column="expense_origin",
                        reason=(
                            "Para USD debe ser local_usd, foreign_goods_travel, "
                            "foreign_digital_service o exempt."
                        ),
                    )
                )
            if usd_settlement not in VALID_SETTLEMENTS:
                errors.append(
                    CsvRowError(
                        row=idx,
                        column="usd_settlement",
                        reason="Para USD debe ser own_usd o ars_card.",
                    )
                )
        elif currency == "ARS" and (expense_origin or usd_settlement):
            errors.append(
                CsvRowError(
                    row=idx,
                    column="expense_origin",
                    reason="Los gastos en ARS no deben incluir origen ni liquidación USD.",
                )
            )

        raw_manual_rate = row.get("manual_exchange_rate", "")
        parsed_manual_rate: Decimal | None = None
        if raw_manual_rate:
            try:
                parsed_manual_rate = _parse_positive_decimal(
                    raw_manual_rate,
                    max_value=MAX_EXCHANGE_RATE,
                    quant=RATE_QUANT,
                    invalid_reason="Si se indica, debe ser un decimal positivo.",
                )
            except ValueError as exc:
                errors.append(
                    CsvRowError(row=idx, column="manual_exchange_rate", reason=str(exc))
                )

        notes = row.get("notes", "") or None
        if notes is not None and len(notes) > MAX_NOTES_LENGTH:
            errors.append(
                CsvRowError(
                    row=idx,
                    column="notes",
                    reason=f"Las notas no pueden superar {MAX_NOTES_LENGTH} caracteres.",
                )
            )

        raw_tags = row.get("tag_names", "")
        tag_names = [t.strip() for t in raw_tags.split("|") if t.strip()] if raw_tags else []

        if len(errors) == row_errors_before and parsed_date is not None and parsed_amount:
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
                    expense_origin=expense_origin if currency == "USD" else None,
                    usd_settlement=usd_settlement if currency == "USD" else None,
                    manual_exchange_rate=parsed_manual_rate,
                    notes=notes,
                )
            )

    if row_count == 0:
        raise AppError(
            code=ErrorCode.CSV_INVALID_FORMAT,
            message="El archivo CSV no contiene filas de gastos.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    return parsed_rows, errors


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
        parsed_rows, errors = parse_and_validate_csv_rows(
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

        # Resolve foreign references & rates BEFORE inserting anything (all-or-nothing).
        resolved_plans: list[dict[str, object]] = []
        for item in parsed_rows:
            row_has_error = False
            category_id: UUID | None = None
            if item.category_name:
                cat = categories_by_name.get(item.category_name.lower())
                if cat is None:
                    errors.append(
                        CsvRowError(
                            row=item.row_number,
                            column="category_name",
                            reason=f"La categoría '{item.category_name}' no existe.",
                        )
                    )
                    row_has_error = True
                else:
                    category_id = cat.id

            tag_ids: list[UUID] = []
            for t_name in item.tag_names:
                tag = tags_by_name.get(t_name.lower())
                if tag is None:
                    errors.append(
                        CsvRowError(
                            row=item.row_number,
                            column="tag_names",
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
                            column="card_name",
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
                    stored_rate = await self._exchange_rates.get_latest_on_or_before(
                        quote_kind=default_kind,
                        target_date=item.expense_date,
                    )
                    if stored_rate is None:
                        errors.append(
                            CsvRowError(
                                row=item.row_number,
                                column="manual_exchange_rate",
                                reason=(
                                    "No hay cotización BNA disponible para esa fecha; "
                                    "indicá manual_exchange_rate."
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

            statement_period: tuple[int, int] | None = None
            if card is not None:
                try:
                    statement_period = resolve_statement_period(
                        item.expense_date, card.closing_day
                    )
                    compute_due_date(*statement_period, card.closing_day, card.due_day)
                except AppError as exc:
                    errors.append(
                        CsvRowError(
                            row=item.row_number, column="expense_date", reason=exc.message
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
                        enabled_rule_ids=None,
                    )
                except AppError as exc:
                    errors.append(
                        CsvRowError(row=item.row_number, column="amount", reason=exc.message)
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

        try:
            for plan in resolved_plans:
                item = plan["row"]  # type: ignore[assignment]
                card = plan["card"]  # type: ignore[assignment]
                statement_id: UUID | None = None
                if card is not None:
                    stmt_year, stmt_month = plan["statement_period"]  # type: ignore[misc]
                    statement = await self._statements.get_or_create_statement(
                        user_id=user_id,
                        card=card,  # type: ignore[arg-type]
                        statement_year=stmt_year,
                        statement_month=stmt_month,
                        require_mutable=True,
                    )
                    statement_id = statement.id

                calc = plan["calc"]  # type: ignore[assignment]
                initial_status = (
                    "pending_confirmation"
                    if item.currency == "USD" and item.payment_method == "credit_card"  # type: ignore[attr-defined]
                    else "confirmed"
                )
                expense = Expense(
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
                    notes=item.notes,  # type: ignore[attr-defined]
                )
                await self._expenses.create(expense)
                tag_ids = plan["tag_ids"]  # type: ignore[assignment]
                if tag_ids:
                    await self._expenses.replace_tags(expense.id, tag_ids)  # type: ignore[arg-type]
                charge_entities = [
                    ExpenseCharge(
                        expense_id=expense.id,
                        charge_rule_id=charge.charge_rule_id,
                        name=charge.name,
                        percentage=charge.percentage,
                        calculation_base=charge.calculation_base,
                        amount_ars=charge.amount_ars,
                    )
                    for charge in calc.charges
                    if charge.enabled
                ]
                if charge_entities:
                    await self._expenses.replace_charges(expense.id, charge_entities)
                total_imported_ars += calc.total_ars

            await self._db.commit()
        except Exception:
            await self._db.rollback()
            raise

        return CsvImportResponse(
            imported_count=len(resolved_plans),
            total_ars=format_decimal_str(round_money(total_imported_ars), MONEY_QUANT),
        )
