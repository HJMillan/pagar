import re
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from html.parser import HTMLParser
from typing import Literal

import httpx
from fastapi import status

from app.core.errors import AppError, ErrorCode
from app.core.money import AR_TIMEZONE, round_rate, today_ar

QuoteKind = Literal["billete", "divisa"]

BNA_URL = "https://www.bna.com.ar/Personas"
DOLARAPI_OFFICIAL_URL = "https://dolarapi.com/v1/dolares/oficial"
DEFAULT_TIMEOUT_SECONDS = 15.0
MAX_RESPONSE_BYTES = 2 * 1024 * 1024
ALLOWED_REDIRECT_HOSTS = frozenset({"www.bna.com.ar", "bna.com.ar", "dolarapi.com"})


def _validate_response_and_read_bytes(response: httpx.Response) -> bytes:
    content = response.content
    if len(content) > MAX_RESPONSE_BYTES:
        raise ValueError("External rate response exceeded max size")
    return content


async def _reject_disallowed_redirect(response: httpx.Response) -> None:
    if not response.is_redirect:
        return
    location = response.headers.get("location")
    if not location:
        return
    target = response.url.join(location)
    if target.scheme != "https" or (target.host or "").lower() not in ALLOWED_REDIRECT_HOSTS:
        raise ValueError("Redirect to disallowed host")


@dataclass(frozen=True)
class FetchedRate:
    source: str
    quote_kind: QuoteKind
    buy: Decimal
    sell: Decimal
    rate_date: date


class ProveedorCotizacion(ABC):
    """Abstract interface to fetch USD/ARS base exchange rates without taxes."""

    @abstractmethod
    async def fetch_rates(self) -> list[FetchedRate]:
        """Return one or more FetchedRate records (billete and/or divisa)."""


def parse_ar_decimal(raw: str) -> Decimal:
    """Parse Argentine/Latin numeric string like '1.000,50' or '1000.50' into Decimal(4dp)."""
    cleaned = raw.strip().replace("$", "").replace("\xa0", "").replace(" ", "")
    if not cleaned:
        raise ValueError("Empty decimal value")
    if "," in cleaned and "." in cleaned:
        # Assume dot is thousands separator and comma is decimal separator when comma is last.
        if cleaned.rfind(",") > cleaned.rfind("."):
            normalized = cleaned.replace(".", "").replace(",", ".")
        else:
            normalized = cleaned.replace(",", "")
    elif "," in cleaned:
        normalized = cleaned.replace(",", ".")
    else:
        normalized = cleaned

    try:
        value = Decimal(normalized)
    except InvalidOperation as exc:
        raise ValueError(f"Invalid decimal string: {raw!r}") from exc

    if value <= Decimal("0"):
        raise ValueError(f"Rate must be positive: {raw!r}")
    return round_rate(value)


def parse_bna_date(raw: str) -> date | None:
    """Extract DD/MM/YYYY date from BNA table header text."""
    match = re.search(r"(\d{1,2})/(\d{1,2})/(\d{4})", raw)
    if not match:
        return None
    day, month, year = int(match.group(1)), int(match.group(2)), int(match.group(3))
    try:
        return date(year, month, day)
    except ValueError:
        return None


class _BnaTableParser(HTMLParser):
    """Minimal stdlib HTML parser for BNA #billetes and #divisas rate tables."""

    def __init__(self) -> None:
        super().__init__()
        self._current_section: QuoteKind | None = None
        self._section_depth = 0
        self._in_tr = False
        self._in_cell = False
        self._cell_parts: list[str] = []
        self._current_row: list[str] = []
        self.rows_by_kind: dict[QuoteKind, list[list[str]]] = {
            "billete": [],
            "divisa": [],
        }

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = dict(attrs)
        div_id = (attr_map.get("id") or "").lower()

        if tag == "div" and div_id in {"billetes", "divisas"} and self._current_section is None:
            self._current_section = "billete" if div_id == "billetes" else "divisa"
            self._section_depth = 1
            return

        if self._current_section is not None:
            if tag == "div":
                self._section_depth += 1
            elif tag == "tr":
                self._in_tr = True
                self._current_row = []
            elif tag in {"td", "th"} and self._in_tr:
                self._in_cell = True
                self._cell_parts = []

    def handle_endtag(self, tag: str) -> None:
        if self._current_section is None:
            return

        if tag in {"td", "th"} and self._in_cell:
            self._in_cell = False
            text = " ".join("".join(self._cell_parts).split())
            self._current_row.append(text)
            self._cell_parts = []
        elif tag == "tr" and self._in_tr:
            self._in_tr = False
            if self._current_row:
                self.rows_by_kind[self._current_section].append(self._current_row)
            self._current_row = []
        elif tag == "div":
            self._section_depth -= 1
            if self._section_depth <= 0:
                self._current_section = None
                self._section_depth = 0

    def handle_data(self, data: str) -> None:
        if self._in_cell:
            self._cell_parts.append(data)


def parse_bna_html(html: str, *, fallback_date: date | None = None) -> list[FetchedRate]:
    """Parse USD billete and divisa rates from BNA Personas HTML."""
    parser = _BnaTableParser()
    parser.feed(html)

    default_date = fallback_date or today_ar()
    results: list[FetchedRate] = []

    for quote_kind in ("billete", "divisa"):
        rows = parser.rows_by_kind[quote_kind]  # type: ignore[index]
        if not rows:
            continue

        section_date = default_date
        for row in rows:
            if not row:
                continue
            parsed_date = parse_bna_date(row[0])
            if parsed_date is not None:
                section_date = parsed_date
                break

        for row in rows:
            if len(row) < 3:
                continue
            label = row[0].lower()
            if "dolar" in label or "dólar" in label:
                buy = parse_ar_decimal(row[1])
                sell = parse_ar_decimal(row[2])
                results.append(
                    FetchedRate(
                        source="bna_scraper",
                        quote_kind=quote_kind,  # type: ignore[arg-type]
                        buy=buy,
                        sell=sell,
                        rate_date=section_date,
                    )
                )
                break

    if not results:
        raise ValueError("No USD rows found in BNA HTML")
    return results


def _parse_iso_to_ar_date(raw: str | None) -> date:
    if not raw:
        return today_ar()
    normalized = raw.replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(normalized)
    except ValueError:
        return today_ar()
    if dt.tzinfo is not None:
        return dt.astimezone(AR_TIMEZONE).date()
    return dt.date()


class BnaScraperProvider(ProveedorCotizacion):
    """Scrapes Banco Nación Personas HTML board for USD billete & divisa."""

    def __init__(
        self,
        *,
        client: httpx.AsyncClient | None = None,
        url: str = BNA_URL,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
    ) -> None:
        self._client = client
        self._url = url
        self._timeout = timeout

    async def fetch_rates(self) -> list[FetchedRate]:
        if self._client is not None:
            response = await self._client.get(self._url, timeout=self._timeout)
            response.raise_for_status()
            _validate_response_and_read_bytes(response)
            return parse_bna_html(response.text)

        async with httpx.AsyncClient(
            headers={"User-Agent": "pag.ar/1.0 (+https://pag.ar)"},
            follow_redirects=True,
            max_redirects=3,
            event_hooks={"response": [_reject_disallowed_redirect]},
        ) as client:
            response = await client.get(self._url, timeout=self._timeout)
            response.raise_for_status()
            _validate_response_and_read_bytes(response)
            return parse_bna_html(response.text)


class DolarApiFallbackProvider(ProveedorCotizacion):
    """Fallback community API returning official USD/ARS buy & sell rates."""

    def __init__(
        self,
        *,
        client: httpx.AsyncClient | None = None,
        url: str = DOLARAPI_OFFICIAL_URL,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
    ) -> None:
        self._client = client
        self._url = url
        self._timeout = timeout

    def _parse_payload(self, payload: object) -> list[FetchedRate]:
        if not isinstance(payload, dict):
            raise ValueError("Unexpected DolarAPI response structure")
        raw_buy = payload.get("compra")
        raw_sell = payload.get("venta")
        if raw_buy is None or raw_sell is None:
            raise ValueError("Missing compra/venta in DolarAPI response")

        buy = parse_ar_decimal(str(raw_buy))
        sell = parse_ar_decimal(str(raw_sell))
        rate_date = _parse_iso_to_ar_date(payload.get("fechaActualizacion"))
        return [
            FetchedRate(
                source="dolarapi",
                quote_kind="billete",
                buy=buy,
                sell=sell,
                rate_date=rate_date,
            )
        ]

    async def fetch_rates(self) -> list[FetchedRate]:
        if self._client is not None:
            response = await self._client.get(self._url, timeout=self._timeout)
            response.raise_for_status()
            _validate_response_and_read_bytes(response)
            return self._parse_payload(response.json())

        async with httpx.AsyncClient(
            follow_redirects=True,
            max_redirects=3,
            event_hooks={"response": [_reject_disallowed_redirect]},
        ) as client:
            response = await client.get(self._url, timeout=self._timeout)
            response.raise_for_status()
            _validate_response_and_read_bytes(response)
            return self._parse_payload(response.json())


class FallbackExchangeRateProvider(ProveedorCotizacion):
    """Tries each configured provider in order until one returns valid rates."""

    def __init__(self, providers: list[ProveedorCotizacion]) -> None:
        self._providers = providers

    async def fetch_rates(self) -> list[FetchedRate]:
        errors: list[str] = []
        for provider in self._providers:
            try:
                rates = await provider.fetch_rates()
                if rates:
                    return rates
                errors.append(f"{provider.__class__.__name__}: respuesta vacía")
            except Exception as exc:  # noqa: BLE001
                errors.append(f"{provider.__class__.__name__}: {type(exc).__name__}")

        raise AppError(
            code=ErrorCode.RATE_SYNC_FAILED,
            message="No se pudo obtener la cotización desde ninguna fuente disponible.",
            status_code=status.HTTP_502_BAD_GATEWAY,
            details={"provider_errors": errors},
        )


def build_default_exchange_rate_provider() -> ProveedorCotizacion:
    return FallbackExchangeRateProvider(
        providers=[
            BnaScraperProvider(),
            DolarApiFallbackProvider(),
        ]
    )
