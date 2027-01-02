"""CSV import and export, and values that the database cannot store."""

import csv
import io
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.services.auth_service import AuthService

MAX_AMOUNT = "999999999999.99"
CSV_HEADER = (
    "expense_date,concept,amount,currency,payment_method,category_name,"
    "tag_names,card_name,expense_origin,usd_settlement,manual_exchange_rate,notes\n"
)
ARS: dict[str, Any] = {
    "concept": "Supermercado",
    "amount": "100.00",
    "currency": "ARS",
    "payment_method": "debit",
    "expense_date": "2026-12-10",
}
USD: dict[str, Any] = {
    **ARS,
    "currency": "USD",
    "expense_origin": "foreign_digital_service",
    "usd_settlement": "ars_card",
    "manual_exchange_rate": "1000",
}
INCOME: dict[str, Any] = {
    "concept": "Sueldo",
    "source_type": "salary",
    "amount": "100.00",
    "currency": "ARS",
    "income_date": "2026-12-01",
}


async def _login(client: AsyncClient, db: AsyncSession, *, email: str) -> dict[str, str]:
    password = "StrongPassword123!"
    await AuthService(db, get_settings()).create_admin_user(
        name="User", email=email, password=password, province_code="AR-C"
    )
    client.cookies.clear()
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    return {"X-CSRF-Token": str(resp.cookies.get("csrf_token"))}


async def _post(
    client: AsyncClient, headers: dict[str, str], path: str, body: dict[str, Any]
) -> dict[str, Any]:
    resp = await client.post(f"/api/v1{path}", headers=headers, json=body)
    assert resp.status_code == 201, resp.text
    data: dict[str, Any] = resp.json()
    return data


async def _import(client: AsyncClient, headers: dict[str, str], rows: str) -> Any:
    return await client.post(
        "/api/v1/expenses/import/csv",
        headers=headers,
        files={"file": ("gastos.csv", (CSV_HEADER + rows).encode(), "text/csv")},
    )


async def test_export_applies_tag_and_type_filters(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    # Another user's tagged expense must never reach the file.
    other = await _login(client, db_session, email="csv-other@pag.ar")
    other_tag = await _post(client, other, "/tags", {"name": "T", "color_token": "category-1"})
    await _post(client, other, "/expenses", {**ARS, "tag_ids": [other_tag["id"]]})

    headers = await _login(client, db_session, email="csv-filters@pag.ar")
    tag = await _post(client, headers, "/tags", {"name": "Viaje", "color_token": "category-1"})
    await _post(client, headers, "/expenses", {**ARS, "concept": "Con", "tag_ids": [tag["id"]]})
    await _post(client, headers, "/expenses", {**ARS, "concept": "Sin"})
    await _post(
        client, headers, "/expenses", {**ARS, "concept": "Devuelto", "entry_type": "refund"}
    )

    async def exported(**params: str) -> list[str]:
        resp = await client.get("/api/v1/reports/expenses.csv", params=params)
        assert resp.status_code == 200, resp.text
        reader = csv.DictReader(io.StringIO(resp.content.decode("utf-8-sig")), delimiter=";")
        return sorted(row["concepto"] for row in reader)

    assert await exported() == ["Con", "Devuelto", "Sin"]
    assert await exported(tag_id=tag["id"]) == ["Con"]
    assert await exported(entry_type="refund") == ["Devuelto"]
    assert await exported(entry_type="expense", view_mode="cash") == ["Con", "Sin"]
    assert await exported(tag_id=other_tag["id"]) == []


async def test_export_applies_settlement_and_status_filters(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="csv-status@pag.ar")
    card = await _post(
        client, headers, "/cards", {"name": "Visa", "closing_day": 24, "due_day": 5}
    )
    on_card = {**USD, "payment_method": "credit_card", "card_id": card["id"]}
    await _post(client, headers, "/expenses", {**ARS, "concept": "Pesos"})
    await _post(client, headers, "/expenses", {**on_card, "concept": "Tarjeta"})
    await _post(
        client, headers, "/expenses", {**USD, "concept": "Propios", "usd_settlement": "own_usd"}
    )

    for params in (
        {"usd_settlement": "own_usd"},
        {"usd_settlement": "ars_card"},
        {"status": "confirmed"},
        {"status": "pending_confirmation"},
        {"status": "cancelled"},
    ):
        listed = (await client.get("/api/v1/expenses", params=params)).json()["items"]
        resp = await client.get("/api/v1/reports/expenses.csv", params=params)
        rows = csv.DictReader(io.StringIO(resp.content.decode("utf-8-sig")), delimiter=";")
        assert sorted(row["concepto"] for row in rows) == sorted(i["concept"] for i in listed), (
            params
        )


async def test_export_includes_cancelled_installments_only_when_asked(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="csv-cancelled@pag.ar")
    card = await _post(
        client, headers, "/cards", {"name": "Visa", "closing_day": 24, "due_day": 5}
    )
    plan = await _post(
        client,
        headers,
        "/installment-plans",
        {
            "concept": "Heladera",
            "card_id": card["id"],
            "currency": "ARS",
            "total_amount": "300.00",
            "total_installments": 3,
            "first_statement_year": 2026,
            "first_statement_month": 12,
            "purchase_date": "2026-12-10",
        },
    )
    resp = await client.post(f"/api/v1/installment-plans/{plan['id']}/cancel", headers=headers)
    assert resp.status_code == 200, resp.text

    async def exported_rows(**params: str) -> int:
        resp = await client.get("/api/v1/reports/expenses.csv", params=params)
        text = io.StringIO(resp.content.decode("utf-8-sig"))
        return len(list(csv.DictReader(text, delimiter=";")))

    assert await exported_rows() == 0
    assert await exported_rows(status="cancelled") == 3


async def test_import_reports_ambiguous_numbers_and_counts_rows(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="csv-numbers@pag.ar")
    resp = await _import(
        client,
        headers,
        "2026-12-10,Bien,10,ARS,debit,,,,,,,\n"
        "2026-12-10,Dudoso,1.234,ARS,debit,,,,,,,\n"
        "mal,Peor,x,XXX,debit,,,,,,,\n"
        "2026-12-10,Sin categoria,10,ARS,debit,Nada,,,,,,\n",
    )
    assert resp.status_code == 422
    details = resp.json()["error"]["details"]
    assert details["total_rows"] == 4
    assert {(err["row"], err["column"]) for err in details["errors"]} == {
        (3, "amount"),
        (4, "expense_date"),
        (4, "amount"),
        (4, "currency"),
        (5, "category_name"),
    }

    ok = await _import(client, headers, '2026-12-10,Heladera,"1.234.567,89",ARS,debit,,,,,,,\n')
    assert ok.status_code == 201, ok.text
    assert ok.json()["total_ars"] == "1234567.89"


async def test_import_reports_rows_that_cannot_be_stored(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="csv-extremes@pag.ar")
    await _post(client, headers, "/cards", {"name": "Visa", "closing_day": 31, "due_day": 5})
    resp = await _import(
        client,
        headers,
        f"2026-12-10,Enorme,{MAX_AMOUNT},USD,debit,,,,exempt,own_usd,1000,\n"
        "9999-12-31,Lejos,10,ARS,credit_card,,,Visa,,,,\n",
    )
    assert resp.status_code == 422, resp.text
    errors = resp.json()["error"]["details"]["errors"]
    assert [(err["row"], err["column"]) for err in errors] == [
        (2, "amount"),
        (3, "expense_date"),
    ]


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("/expenses", {**ARS, "concept": "a\x00b"}),
        ("/expenses", {**ARS, "notes": "\x00"}),
        ("/incomes", {**INCOME, "concept": "a\x00b"}),
        ("/tags", {"name": "a\x00b", "color_token": "category-1"}),
        ("/expenses", {**ARS, "amount": "0.001"}),
        ("/incomes", {**INCOME, "amount": "0.001"}),
        ("/expenses", {**USD, "manual_exchange_rate": "0.00001"}),
        (
            "/recurring-expenses",
            {
                "concept": "R",
                "amount": "0.001",
                "payment_method": "debit",
                "start_date": "2026-12-01",
            },
        ),
        ("/expenses", {**USD, "amount": MAX_AMOUNT}),
        ("/expenses/preview", {**USD, "amount": MAX_AMOUNT}),
        # The base fits, but not once the taxes are added.
        ("/expenses", {**USD, "amount": MAX_AMOUNT, "manual_exchange_rate": "1"}),
        (
            "/incomes",
            {**INCOME, "currency": "USD", "amount": MAX_AMOUNT, "manual_exchange_rate": "1000"},
        ),
        (
            "/incomes",
            {**INCOME, "currency": "USD", "amount": "0.01", "manual_exchange_rate": "0.1"},
        ),
    ],
)
async def test_values_that_cannot_be_stored_are_validation_errors(
    client: AsyncClient, db_session: AsyncSession, path: str, body: dict[str, Any]
) -> None:
    headers = await _login(client, db_session, email="extremes@pag.ar")
    resp = await client.post(f"/api/v1{path}", headers=headers, json=body)
    assert resp.status_code == 422, resp.text
    error = resp.json()["error"]
    assert error["code"] == "COMMON_VALIDATION_ERROR"
    assert error["message"]


async def test_extreme_dates_and_plans_are_validation_errors(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="extreme-dates@pag.ar")
    card = await _post(client, headers, "/cards", {"name": "V", "closing_day": 30, "due_day": 5})
    plan = {
        "card_id": card["id"],
        "concept": "Notebook",
        "purchase_date": "2026-12-10",
        "currency": "ARS",
        "input_mode": "per_installment",
        "installment_amount": MAX_AMOUNT,
        "total_installments": 3,
        "starting_installment": 1,
        "first_statement_year": 2026,
        "first_statement_month": 12,
    }
    card_expense = {
        **ARS,
        "payment_method": "credit_card",
        "card_id": card["id"],
        "expense_date": "9999-12-31",
    }
    for path, body in (("/installment-plans", plan), ("/expenses", card_expense)):
        resp = await client.post(f"/api/v1{path}", headers=headers, json=body)
        assert resp.status_code == 422, resp.text
        assert resp.json()["error"]["code"] == "COMMON_VALIDATION_ERROR"

    for query in (
        "/expenses?search=%00",
        "/statistics?date_to=0001-01-01",
        "/statistics?date_from=0001-01-01&date_to=0001-02-01",
    ):
        resp = await client.get(f"/api/v1{query}")
        assert resp.status_code == 422, f"{query}: {resp.text}"
        assert resp.json()["error"]["code"] == "COMMON_VALIDATION_ERROR"


async def test_an_exported_file_can_be_imported_again(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="csv-round-trip@pag.ar")
    card = await _post(
        client, headers, "/cards", {"name": "Visa", "closing_day": 20, "due_day": 5}
    )
    for name in ("Casa", "Viaje"):
        await _post(client, headers, "/tags", {"name": name, "color_token": "category-1"})
    tags = (await client.get("/api/v1/tags")).json()
    categories = (await client.get("/api/v1/categories")).json()
    notes = {"notes": "-10% con cupón; \"martes\"", "category_id": categories[0]["id"]}
    for body in (
        {**ARS, **notes, "amount": "1234567.89", "tag_ids": [tag["id"] for tag in tags]},
        {**ARS, "concept": "=Café", "payment_method": "credit_card", "card_id": card["id"]},
        {**ARS, "concept": "Devolución", "amount": "40.00", "entry_type": "refund"},
        {**USD, "concept": "Con impuestos", "payment_method": "transfer_wallet"},
        {**USD, "concept": "Sin impuestos", "enabled_charge_rule_ids": []},
    ):
        await _post(client, headers, "/expenses", body)

    async def export() -> tuple[bytes, list[dict[str, str]]]:
        resp = await client.get("/api/v1/reports/expenses.csv", params={"view_mode": "accrual"})
        text = io.StringIO(resp.content.decode("utf-8-sig"))
        return resp.content, sorted(
            csv.DictReader(text, delimiter=";"), key=lambda row: row["concepto"]
        )

    content, before = await export()
    for expense in (await client.get("/api/v1/expenses")).json()["items"]:
        await client.delete(f"/api/v1/expenses/{expense['id']}", headers=headers)
    resp = await client.post(
        "/api/v1/expenses/import/csv",
        headers=headers,
        files={"file": ("gastos.csv", content, "text/csv")},
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["imported_count"] == 5
    _, after = await export()
    assert after == before


async def test_import_warns_when_taxes_are_not_those_of_the_file(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _login(client, db_session, email="csv-taxes@pag.ar")
    header = CSV_HEADER.strip() + ",impuestos_ars\n"
    usd = "2026-12-10,Steam,10,USD,debit,,,,foreign_digital_service,ars_card,1000,"

    async def send(charges: str) -> Any:
        return await client.post(
            "/api/v1/expenses/import/csv",
            headers=headers,
            files={"file": ("gastos.csv", f"{header}{usd},{charges}\n".encode(), "text/csv")},
        )

    wrong = await send("1")
    assert wrong.status_code == 422
    errors = wrong.json()["error"]["details"]["errors"]
    assert [(err["row"], err["column"]) for err in errors] == [(2, "impuestos_ars")]
    assert (await send("0")).json()["total_ars"] == "10000.00"
    assert Decimal((await send("")).json()["total_ars"]) > Decimal("10000.00")
