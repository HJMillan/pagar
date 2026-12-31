from datetime import date
from decimal import Decimal

import httpx
import pytest

from app.core.errors import AppError, ErrorCode
from app.integrations.exchange_rate_provider import (
    BnaScraperProvider,
    DolarApiFallbackProvider,
    FallbackExchangeRateProvider,
    _reject_disallowed_redirect,
    parse_ar_decimal,
    parse_bna_html,
)

SAMPLE_BNA_HTML = """
<html>
  <body>
    <div id="billetes">
      <table>
        <thead>
          <tr><th>28/12/2026</th><th>Compra</th><th>Venta</th></tr>
        </thead>
        <tbody>
          <tr><td>Dolar U.S.A</td><td>980,50</td><td>1.000,25</td></tr>
          <tr><td>Euro</td><td>1.050,00</td><td>1.100,00</td></tr>
        </tbody>
      </table>
    </div>
    <div id="divisas">
      <table>
        <thead>
          <tr><th>28/12/2026</th><th>Compra</th><th>Venta</th></tr>
        </thead>
        <tbody>
          <tr><td>Dolar U.S.A</td><td>990,00</td><td>999,50</td></tr>
        </tbody>
      </table>
    </div>
  </body>
</html>
"""


def test_parse_ar_decimal_formats() -> None:
    assert parse_ar_decimal("1.000,50") == Decimal("1000.5000")
    assert parse_ar_decimal("980,25") == Decimal("980.2500")
    assert parse_ar_decimal("1045.75") == Decimal("1045.7500")
    assert parse_ar_decimal("$ 1.234,5678") == Decimal("1234.5678")


def test_parse_bna_html_extracts_billete_and_divisa() -> None:
    rates = parse_bna_html(SAMPLE_BNA_HTML)
    assert len(rates) == 2

    billete = next(r for r in rates if r.quote_kind == "billete")
    assert billete.source == "bna_scraper"
    assert billete.buy == Decimal("980.5000")
    assert billete.sell == Decimal("1000.2500")
    assert billete.rate_date == date(2026, 12, 28)

    divisa = next(r for r in rates if r.quote_kind == "divisa")
    assert divisa.source == "bna_scraper"
    assert divisa.buy == Decimal("990.0000")
    assert divisa.sell == Decimal("999.5000")


async def test_fallback_provider_uses_dolarapi_when_bna_fails() -> None:
    def bna_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, text="Service unavailable")

    def dolarapi_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "compra": 985.5,
                "venta": 1025.0,
                "fechaActualizacion": "2026-12-28T18:00:00.000Z",
            },
        )

    bna_client = httpx.AsyncClient(transport=httpx.MockTransport(bna_handler))
    dolarapi_client = httpx.AsyncClient(transport=httpx.MockTransport(dolarapi_handler))

    provider = FallbackExchangeRateProvider(
        [
            BnaScraperProvider(client=bna_client),
            DolarApiFallbackProvider(client=dolarapi_client),
        ]
    )
    async with bna_client, dolarapi_client:
        rates = await provider.fetch_rates()

    assert len(rates) == 1
    assert rates[0].source == "dolarapi"
    assert rates[0].quote_kind == "billete"
    assert rates[0].buy == Decimal("985.5000")
    assert rates[0].sell == Decimal("1025.0000")
    assert rates[0].rate_date == date(2026, 12, 28)


async def test_fallback_provider_raises_rate_sync_failed_when_all_fail() -> None:
    def failing_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text="boom")

    client = httpx.AsyncClient(transport=httpx.MockTransport(failing_handler))
    provider = FallbackExchangeRateProvider(
        [
            BnaScraperProvider(client=client),
            DolarApiFallbackProvider(client=client),
        ]
    )
    async with client:
        with pytest.raises(AppError) as exc_info:
            await provider.fetch_rates()

    assert exc_info.value.code == ErrorCode.RATE_SYNC_FAILED
    assert exc_info.value.status_code == 502
    provider_errors = exc_info.value.details["provider_errors"]
    assert all("HTTPStatusError" in entry for entry in provider_errors)
    assert all("boom" not in entry for entry in provider_errors)


async def test_reject_disallowed_redirect_blocks_external_hosts() -> None:
    req = httpx.Request("GET", "https://www.bna.com.ar/Personas")
    bad_redirect = httpx.Response(
        302,
        headers={"Location": "https://evil.example/steal"},
        request=req,
    )
    with pytest.raises(ValueError, match="disallowed host"):
        await _reject_disallowed_redirect(bad_redirect)

    http_downgrade = httpx.Response(
        302,
        headers={"Location": "http://www.bna.com.ar/Personas"},
        request=req,
    )
    with pytest.raises(ValueError, match="disallowed host"):
        await _reject_disallowed_redirect(http_downgrade)

    allowed_redirect = httpx.Response(
        302,
        headers={"Location": "https://dolarapi.com/v1/dolares/oficial"},
        request=req,
    )
    await _reject_disallowed_redirect(allowed_redirect)
