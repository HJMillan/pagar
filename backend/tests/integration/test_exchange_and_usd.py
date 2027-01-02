from datetime import date
from decimal import Decimal
from unittest.mock import patch

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.integrations.exchange_rate_provider import FetchedRate, ProveedorCotizacion
from app.services.auth_service import AuthService


class _FakeProvider(ProveedorCotizacion):
    def __init__(self, rates: list[FetchedRate]) -> None:
        self._rates = rates

    async def fetch_rates(self) -> list[FetchedRate]:
        return self._rates


async def _login_and_get_csrf(client: AsyncClient, email: str, password: str) -> str:
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    csrf = resp.cookies.get("csrf_token")
    assert csrf is not None
    return csrf


async def _create_user_and_login(
    client: AsyncClient,
    db: AsyncSession,
    *,
    email: str,
    password: str = "StrongPass123!",
    role: str = "user",
    province_code: str = "AR-C",
) -> str:
    auth_service = AuthService(db, get_settings())
    if role == "admin":
        await auth_service.create_admin_user(
            name="Admin",
            email=email,
            password=password,
            province_code=province_code,
        )
    else:
        await auth_service._create_user_with_defaults(
            name="User",
            email=email,
            password=password,
            role="user",
            province_code=province_code,
        )
        await db.commit()
    client.cookies.clear()
    return await _login_and_get_csrf(client, email, password)


async def test_manual_exchange_rate_requires_admin_and_priority_works(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    user_csrf = await _create_user_and_login(client, db_session, email="user@pag.ar", role="user")
    forbidden_resp = await client.post(
        "/api/v1/exchange-rates",
        headers={"X-CSRF-Token": user_csrf},
        json={
            "quote_kind": "billete",
            "buy": "980.0000",
            "sell": "1000.0000",
            "rate_date": "2026-12-26",
        },
    )
    assert forbidden_resp.status_code == 403
    assert forbidden_resp.json()["error"]["code"] == "AUTH_FORBIDDEN"

    # Seed bna_scraper via internal sync-rates endpoint (cron secret required).
    no_secret_resp = await client.post("/api/v1/internal/sync-rates")
    assert no_secret_resp.status_code == 401
    assert no_secret_resp.json()["error"]["code"] == "AUTH_INVALID_CRON_SECRET"

    fake_provider = _FakeProvider(
        [
            FetchedRate(
                source="bna_scraper",
                quote_kind="billete",
                buy=Decimal("970.0000"),
                sell=Decimal("990.0000"),
                rate_date=date(2026, 12, 26),
            )
        ]
    )
    cron_secret = get_settings().cron_secret
    with patch(
        "app.services.exchange_rate_service.build_default_exchange_rate_provider",
        return_value=fake_provider,
    ):
        sync1 = await client.post(
            "/api/v1/internal/sync-rates",
            headers={"X-Cron-Secret": cron_secret},
        )
        sync2 = await client.post(
            "/api/v1/internal/sync-rates",
            headers={"X-Cron-Secret": cron_secret},
        )

    assert sync1.status_code == 200
    assert sync2.status_code == 200
    assert sync1.json()["synced_count"] == 1
    assert sync2.json()["synced_count"] == 1

    # Admin loads manual rate on same date -> manual_admin takes priority over bna_scraper.
    admin_csrf = await _create_user_and_login(
        client, db_session, email="admin@pag.ar", role="admin"
    )
    create_resp = await client.post(
        "/api/v1/exchange-rates",
        headers={"X-CSRF-Token": admin_csrf},
        json={
            "quote_kind": "billete",
            "buy": "980.0000",
            "sell": "1000.0000",
            "rate_date": "2026-12-26",
        },
    )
    assert create_resp.status_code == 201
    assert create_resp.json()["source"] == "manual_admin"

    # Sunday lookup falls back to Friday 2026-12-26 with is_fallback_date=True.
    latest_resp = await client.get(
        "/api/v1/exchange-rates/latest?quote_kind=billete&rate_side=sell&date=2026-12-28"
    )
    assert latest_resp.status_code == 200
    latest = latest_resp.json()
    assert latest["source"] == "manual_admin"
    assert latest["selected_rate"] == "1000.0000"
    assert latest["rate_date"] == "2026-12-26"
    assert latest["is_fallback_date"] is True


async def test_charge_rules_crud_validation_and_user_isolation(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    csrf_a = await _create_user_and_login(client, db_session, email="a@pag.ar")
    rules_a = (await client.get("/api/v1/charge-rules")).json()
    assert len(rules_a) == 3

    invalid_dates_resp = await client.post(
        "/api/v1/charge-rules",
        headers={"X-CSRF-Token": csrf_a},
        json={
            "code": "BAD_DATES",
            "name": "Regla inválida",
            "percentage": "1.50",
            "valid_from": "2026-12-31",
            "valid_to": "2026-01-01",
        },
    )
    assert invalid_dates_resp.status_code == 422
    assert invalid_dates_resp.json()["error"]["code"] == "CHARGE_RULE_INVALID_DATES"

    created_resp = await client.post(
        "/api/v1/charge-rules",
        headers={"X-CSRF-Token": csrf_a},
        json={
            "code": "SELLOS_CUSTOM",
            "name": "Impuesto de Sellos",
            "percentage": "1.20",
            "applies_to_currency": "ARS",
        },
    )
    assert created_resp.status_code == 201
    rule_a_id = created_resp.json()["id"]

    # Switch to user_b -> cannot edit or delete user_a's rule (404 COMMON_NOT_FOUND).
    csrf_b = await _create_user_and_login(client, db_session, email="b@pag.ar")
    put_b = await client.put(
        f"/api/v1/charge-rules/{rule_a_id}",
        headers={"X-CSRF-Token": csrf_b},
        json={"percentage": "9.00"},
    )
    del_b = await client.delete(
        f"/api/v1/charge-rules/{rule_a_id}",
        headers={"X-CSRF-Token": csrf_b},
    )
    assert put_b.status_code == 404
    assert put_b.json()["error"]["code"] == "COMMON_NOT_FOUND"
    assert del_b.status_code == 404
    assert del_b.json()["error"]["code"] == "COMMON_NOT_FOUND"


async def test_usd_expense_auto_rate_toggle_repeat_and_historical_immutability(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    admin_csrf = await _create_user_and_login(
        client, db_session, email="owner@pag.ar", role="admin", province_code="AR-C"
    )
    # Load base rate BNA billete 1000.0000 on 2026-12-20
    rate_resp = await client.post(
        "/api/v1/exchange-rates",
        headers={"X-CSRF-Token": admin_csrf},
        json={
            "quote_kind": "billete",
            "buy": "980.0000",
            "sell": "1000.0000",
            "rate_date": "2026-12-20",
        },
    )
    assert rate_resp.status_code == 201

    # Preview USD 100 foreign_digital_service + own_usd on 2026-12-22 (fallback to 2026-12-20)
    preview_resp = await client.post(
        "/api/v1/expenses/preview",
        headers={"X-CSRF-Token": admin_csrf},
        json={
            "amount": "100.00",
            "currency": "USD",
            "payment_method": "debit",
            "expense_origin": "foreign_digital_service",
            "usd_settlement": "own_usd",
            "expense_date": "2026-12-22",
        },
    )
    assert preview_resp.status_code == 200
    preview = preview_resp.json()
    assert preview["exchange_rate"] == "1000.0000"
    assert preview["rate_date"] == "2026-12-20"
    assert preview["is_fallback_date"] is True
    assert preview["charges_ars"] == "23000.00"
    assert preview["total_ars"] == "123000.00"
    assert preview["real_cashflow"] == {
        "capital_amount": "100.00",
        "capital_currency": "USD",
        "taxes_ars": "23000.00",
    }

    # Save expense
    create_resp = await client.post(
        "/api/v1/expenses",
        headers={"X-CSRF-Token": admin_csrf},
        json={
            "concept": "Steam Game",
            "amount": "100.00",
            "currency": "USD",
            "payment_method": "debit",
            "expense_origin": "foreign_digital_service",
            "usd_settlement": "own_usd",
            "expense_date": "2026-12-22",
        },
    )
    assert create_resp.status_code == 201
    expense_id = create_resp.json()["id"]
    assert create_resp.json()["total_ars"] == "123000.00"

    # Modify IIBB_DIGITAL from 2.00% -> 5.00% and add a newer rate 1200.0000
    rules = (await client.get("/api/v1/charge-rules")).json()
    iibb_rule = next(r for r in rules if r["code"] == "IIBB_DIGITAL")
    update_rule_resp = await client.put(
        f"/api/v1/charge-rules/{iibb_rule['id']}",
        headers={"X-CSRF-Token": admin_csrf},
        json={"percentage": "5.00"},
    )
    assert update_rule_resp.status_code == 200

    new_rate_resp = await client.post(
        "/api/v1/exchange-rates",
        headers={"X-CSRF-Token": admin_csrf},
        json={
            "quote_kind": "billete",
            "buy": "1180.0000",
            "sell": "1200.0000",
            "rate_date": "2026-12-28",
        },
    )
    assert new_rate_resp.status_code == 201

    # Historical expense MUST remain immutable ($ 123.000,00 at 1000.0000)
    historical = (await client.get(f"/api/v1/expenses/{expense_id}")).json()
    assert historical["exchange_rate"] == "1000.0000"
    assert historical["charges_ars"] == "23000.00"
    assert historical["total_ars"] == "123000.00"

    # Repeat expense fetches latest rate (1200.0000) and updated IIBB (5.00% -> 26% total taxes)
    repeated_resp = await client.post(
        f"/api/v1/expenses/{expense_id}/repeat",
        headers={"X-CSRF-Token": admin_csrf},
    )
    assert repeated_resp.status_code == 201
    repeated = repeated_resp.json()
    assert repeated["exchange_rate"] == "1200.0000"
    assert repeated["base_amount_ars"] == "120000.00"
    assert repeated["charges_ars"] == "31200.00"
    assert repeated["total_ars"] == "151200.00"


async def test_foreign_game_is_saved_filtered_exported_and_repeated(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    csrf = await _create_user_and_login(
        client, db_session, email="gamer@pag.ar", role="user", province_code="AR-C"
    )
    headers = {"X-CSRF-Token": csrf}
    usd = {
        "concept": "Juego",
        "amount": "100.00",
        "currency": "USD",
        "expense_origin": "foreign_game",
        "usd_settlement": "ars_card",
    }
    card = await client.post(
        "/api/v1/cards",
        headers=headers,
        json={"name": "Visa", "issuer": "Galicia", "closing_day": 20, "due_day": 5},
    )
    assert card.status_code == 201, card.text
    on_card = {"payment_method": "credit_card", "card_id": card.json()["id"]}

    created = await client.post(
        "/api/v1/expenses",
        headers=headers,
        json=usd
        | {
            "payment_method": "debit",
            "expense_date": "2026-12-22",
            "manual_exchange_rate": "1000.0000",
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["charges_ars"] == "23000.00"
    assert created.json()["total_ars"] == "123000.00"

    template = await client.post(
        "/api/v1/expense-templates",
        headers=headers,
        json=usd | {"name": "Juego", "payment_method": "debit"},
    )
    assert template.status_code == 201, template.text
    recurring = await client.post(
        "/api/v1/recurring-expenses",
        headers=headers,
        json=usd | on_card | {"start_date": "2027-02-10", "day_of_month": 10},
    )
    assert recurring.status_code == 201, recurring.text
    plan = await client.post(
        "/api/v1/installment-plans",
        headers=headers,
        json=usd
        | {
            "card_id": card.json()["id"],
            "total_amount": "100.00",
            "total_installments": 3,
            "first_statement_year": 2027,
            "first_statement_month": 1,
            "purchase_date": "2026-12-22",
            "manual_exchange_rate": "1000.0000",
        },
    )
    assert plan.status_code == 201, plan.text

    filtered = (await client.get("/api/v1/expenses?expense_origin=foreign_game")).json()
    assert created.json()["id"] in {item["id"] for item in filtered["items"]}
    stats = (await client.get("/api/v1/statistics?expense_origin=foreign_game")).json()
    assert [row["expense_origin"] for row in stats["by_origin"]] == ["foreign_game"]

    # The export names it in Spanish, and importing that name brings the same origin back
    exported = await client.get("/api/v1/reports/expenses.csv")
    assert "Juegos exterior" in exported.content.decode("utf-8-sig")
    row = (
        "fecha_gasto,concepto,monto_original,moneda,medio_pago,categoria,etiquetas,tarjeta,"
        "origen_usd,liquidacion_usd,cotizacion_base,notas\n"
        "2026-12-23,Juego CSV,100.00,USD,Débito,Entretenimiento,,,"
        "Juegos exterior,Dólar tarjeta,1000.0000,\n"
    )
    imported = await client.post(
        "/api/v1/expenses/import/csv",
        headers=headers,
        files={"file": ("juegos.csv", row.encode(), "text/csv")},
    )
    assert imported.status_code in (200, 201), imported.text
    found = (await client.get("/api/v1/expenses?search=Juego%20CSV")).json()["items"][0]
    assert found["expense_origin"] == "foreign_game"
    assert found["charges_ars"] == "23000.00"
