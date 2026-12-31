from datetime import UTC, datetime

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import set_clock_provider
from app.core.config import get_settings
from app.core.security import CSRF_COOKIE_NAME, CSRF_HEADER_NAME
from app.services.auth_service import AuthService


async def _login_as(client: AsyncClient, email: str, password: str) -> str:
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    return resp.cookies[CSRF_COOKIE_NAME]


async def test_categories_crud_soft_delete_and_name_reuse(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    settings = get_settings()
    service = AuthService(db_session, settings)
    await service.create_admin_user(name="Admin", email="cat@pag.ar", password="Password123!")
    csrf = await _login_as(client, "cat@pag.ar", "Password123!")
    headers = {CSRF_HEADER_NAME: csrf}

    # Reject literal hex color token
    bad_color = await client.post(
        "/api/v1/categories",
        json={"name": "Hex", "color_token": "#ff0000", "icon": "tag"},
        headers=headers,
    )
    assert bad_color.status_code == 422

    # Create category
    created = await client.post(
        "/api/v1/categories",
        json={"name": "Mascotas", "color_token": "category-3", "icon": "paw-print"},
        headers=headers,
    )
    assert created.status_code == 201
    cat_id = created.json()["id"]

    # Case-insensitive duplicate active name -> 409
    dup = await client.post(
        "/api/v1/categories",
        json={"name": "mascotas", "color_token": "category-4", "icon": "paw-print"},
        headers=headers,
    )
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "COMMON_CONFLICT"

    # Link an expense to that category
    exp = await client.post(
        "/api/v1/expenses",
        json={
            "concept": "Veterinaria",
            "amount": "25000.00",
            "currency": "ARS",
            "payment_method": "debit",
            "category_id": cat_id,
            "expense_date": "2026-12-20",
        },
        headers=headers,
    )
    assert exp.status_code == 201
    exp_id = exp.json()["id"]

    # Soft-delete category
    deleted = await client.delete(f"/api/v1/categories/{cat_id}", headers=headers)
    assert deleted.status_code == 204

    # Historical expense preserves category details marked as is_deleted=True
    fetched_exp = await client.get(f"/api/v1/expenses/{exp_id}")
    assert fetched_exp.status_code == 200
    assert fetched_exp.json()["category"]["name"] == "Mascotas"
    assert fetched_exp.json()["category"]["is_deleted"] is True

    # Name can be reused after soft-delete thanks to partial unique index
    recreated = await client.post(
        "/api/v1/categories",
        json={"name": "Mascotas", "color_token": "category-2", "icon": "paw-print"},
        headers=headers,
    )
    assert recreated.status_code == 201
    assert recreated.json()["id"] != cat_id


async def test_expenses_preview_crud_filters_repeat_and_templates(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    settings = get_settings()
    service = AuthService(db_session, settings)
    await service.create_admin_user(name="Admin", email="exp@pag.ar", password="Password123!")
    csrf = await _login_as(client, "exp@pag.ar", "Password123!")
    headers = {CSRF_HEADER_NAME: csrf}

    categories = (await client.get("/api/v1/categories")).json()
    cat_food = next(item for item in categories if item["name"] == "Alimentación")

    tag_resp = await client.post(
        "/api/v1/tags",
        json={"name": "Mensual", "color_token": "category-5"},
        headers=headers,
    )
    assert tag_resp.status_code == 201
    tag_id = tag_resp.json()["id"]

    # Duplicate tag conflict and soft-delete reuse
    tag_dup = await client.post(
        "/api/v1/tags",
        json={"name": "mensual", "color_token": "category-6"},
        headers=headers,
    )
    assert tag_dup.status_code == 409

    # Backend preview in ARS
    preview = await client.post(
        "/api/v1/expenses/preview",
        json={
            "amount": "12500.505",
            "currency": "ARS",
            "payment_method": "transfer_wallet",
            "expense_date": "2026-12-15",
        },
        headers=headers,
    )
    assert preview.status_code == 200
    assert preview.json()["base_amount_ars"] == "12500.51"
    assert preview.json()["total_ars"] == "12500.51"

    # Reject USD fields on ARS expense
    bad_ars = await client.post(
        "/api/v1/expenses",
        json={
            "concept": "Bad",
            "amount": "100.00",
            "currency": "ARS",
            "payment_method": "cash",
            "expense_origin": "foreign_digital_service",
            "expense_date": "2026-12-15",
        },
        headers=headers,
    )
    assert bad_ars.status_code == 422
    assert bad_ars.json()["error"]["code"] == "EXPENSE_INVALID_USD_FIELDS"

    # Create ARS expense with category and tag
    created = await client.post(
        "/api/v1/expenses",
        json={
            "concept": "Supermercado Día",
            "amount": "12500.50",
            "currency": "ARS",
            "payment_method": "debit",
            "category_id": cat_food["id"],
            "tag_ids": [tag_id],
            "expense_date": "2026-12-10",
            "notes": "Compra semanal",
        },
        headers=headers,
    )
    assert created.status_code == 201
    exp_id = created.json()["id"]
    assert created.json()["total_ars"] == "12500.50"
    assert len(created.json()["tags"]) == 1

    # Update expense
    updated = await client.put(
        f"/api/v1/expenses/{exp_id}",
        json={
            "concept": "Supermercado Carrefour",
            "amount": "18000.00",
            "currency": "ARS",
            "payment_method": "transfer_wallet",
            "category_id": cat_food["id"],
            "tag_ids": [tag_id],
            "expense_date": "2026-12-10",
        },
        headers=headers,
    )
    assert updated.status_code == 200
    assert updated.json()["concept"] == "Supermercado Carrefour"
    assert updated.json()["total_ars"] == "18000.00"

    # Repeat expense uses current date in America/Argentina/Buenos_Aires (UTC-3)
    set_clock_provider(lambda: datetime(2026, 12, 30, 1, 0, 0, tzinfo=UTC))
    repeated = await client.post(f"/api/v1/expenses/{exp_id}/repeat", headers=headers)
    assert repeated.status_code == 201
    assert repeated.json()["id"] != exp_id
    assert repeated.json()["expense_date"] == "2026-12-29"
    assert repeated.json()["total_ars"] == "18000.00"

    # Filters & search
    filtered = await client.get(
        "/api/v1/expenses",
        params={
            "year": 2026,
            "month": 12,
            "tag_id": tag_id,
            "payment_method": "transfer_wallet",
            "search": "carrefour",
            "page": 1,
            "page_size": 10,
        },
    )
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 2
    assert filtered.json()["total_pages"] == 1

    # Delete one expense (soft-delete)
    del_resp = await client.delete(f"/api/v1/expenses/{exp_id}", headers=headers)
    assert del_resp.status_code == 204
    after_del = await client.get("/api/v1/expenses")
    assert after_del.json()["total"] == 1

    # Expense templates CRUD
    tpl = await client.post(
        "/api/v1/expense-templates",
        json={
            "name": "Café oficina",
            "concept": "Café",
            "amount": "3500.00",
            "currency": "ARS",
            "category_id": cat_food["id"],
            "payment_method": "cash",
            "tag_ids": [tag_id],
        },
        headers=headers,
    )
    assert tpl.status_code == 201
    tpl_id = tpl.json()["id"]
    tpl_dup = await client.post(
        "/api/v1/expense-templates",
        json={
            "name": "café oficina",
            "concept": "Café",
            "currency": "ARS",
            "payment_method": "cash",
        },
        headers=headers,
    )
    assert tpl_dup.status_code == 409
    del_tpl = await client.delete(f"/api/v1/expense-templates/{tpl_id}", headers=headers)
    assert del_tpl.status_code == 204
    assert (await client.get("/api/v1/expense-templates")).json() == []


async def test_expenses_tags_templates_strict_user_isolation(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "allow_public_registration", True)

    reg_a = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "User A",
            "email": "exp_a@pag.ar",
            "password": "Password123!",
            "province_code": "AR-C",
        },
    )
    csrf_a = reg_a.cookies[CSRF_COOKIE_NAME]
    headers_a = {CSRF_HEADER_NAME: csrf_a}
    cat_a_id = (await client.get("/api/v1/categories")).json()[0]["id"]
    tag_a_id = (
        await client.post(
            "/api/v1/tags",
            json={"name": "Privado", "color_token": "category-1"},
            headers=headers_a,
        )
    ).json()["id"]
    exp_a_id = (
        await client.post(
            "/api/v1/expenses",
            json={
                "concept": "Gasto privado A",
                "amount": "5000.00",
                "currency": "ARS",
                "payment_method": "cash",
                "category_id": cat_a_id,
                "tag_ids": [tag_a_id],
                "expense_date": "2026-12-20",
            },
            headers=headers_a,
        )
    ).json()["id"]
    tpl_a_id = (
        await client.post(
            "/api/v1/expense-templates",
            json={
                "name": "Plantilla A",
                "concept": "Gasto A",
                "currency": "ARS",
                "payment_method": "cash",
            },
            headers=headers_a,
        )
    ).json()["id"]

    await client.post("/api/v1/auth/logout", headers=headers_a)
    reg_b = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "User B",
            "email": "exp_b@pag.ar",
            "password": "Password123!",
            "province_code": "AR-B",
        },
    )
    headers_b = {CSRF_HEADER_NAME: reg_b.cookies[CSRF_COOKIE_NAME]}

    # user_b cannot access/modify/delete/repeat user_a's resources
    assert (await client.get(f"/api/v1/expenses/{exp_a_id}")).status_code == 404
    assert (
        await client.put(
            f"/api/v1/expenses/{exp_a_id}",
            json={
                "concept": "Hack",
                "amount": "1.00",
                "currency": "ARS",
                "payment_method": "cash",
                "expense_date": "2026-12-20",
            },
            headers=headers_b,
        )
    ).status_code == 404
    del_cross = await client.delete(f"/api/v1/expenses/{exp_a_id}", headers=headers_b)
    assert del_cross.status_code == 404
    assert (
        await client.post(f"/api/v1/expenses/{exp_a_id}/repeat", headers=headers_b)
    ).status_code == 404
    assert (await client.delete(f"/api/v1/tags/{tag_a_id}", headers=headers_b)).status_code == 404
    assert (
        await client.delete(f"/api/v1/expense-templates/{tpl_a_id}", headers=headers_b)
    ).status_code == 404

    # user_b cannot attach user_a's category or tag when creating an expense
    attach_cat = await client.post(
        "/api/v1/expenses",
        json={
            "concept": "Intento",
            "amount": "100.00",
            "currency": "ARS",
            "payment_method": "cash",
            "category_id": cat_a_id,
            "expense_date": "2026-12-20",
        },
        headers=headers_b,
    )
    assert attach_cat.status_code == 404

    attach_tag = await client.post(
        "/api/v1/expenses",
        json={
            "concept": "Intento tag",
            "amount": "100.00",
            "currency": "ARS",
            "payment_method": "cash",
            "tag_ids": [tag_a_id],
            "expense_date": "2026-12-20",
        },
        headers=headers_b,
    )
    assert attach_tag.status_code == 404


async def test_expense_template_card_id_idor_and_soft_delete_rejected(
    client: AsyncClient,
    monkeypatch,
) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "allow_public_registration", True)

    reg_a = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "Card Owner",
            "email": "tpl_card_a@pag.ar",
            "password": "Password123!",
            "province_code": "AR-C",
        },
    )
    assert reg_a.status_code == 201
    headers_a = {CSRF_HEADER_NAME: reg_a.cookies[CSRF_COOKIE_NAME]}

    card_a_resp = await client.post(
        "/api/v1/cards",
        json={"name": "Visa Privada A", "closing_day": 20, "due_day": 5},
        headers=headers_a,
    )
    assert card_a_resp.status_code == 201
    card_a_id = card_a_resp.json()["id"]

    await client.post("/api/v1/auth/logout", headers=headers_a)
    reg_b = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "Other User",
            "email": "tpl_card_b@pag.ar",
            "password": "Password123!",
            "province_code": "AR-B",
        },
    )
    assert reg_b.status_code == 201
    headers_b = {CSRF_HEADER_NAME: reg_b.cookies[CSRF_COOKIE_NAME]}

    nonexistent_card_id = "00000000-0000-0000-0000-000000000999"

    # user_b cannot create a template referencing user_a's card or an unknown card UUID
    for bad_card_id in (card_a_id, nonexistent_card_id):
        resp = await client.post(
            "/api/v1/expense-templates",
            json={
                "name": f"Plantilla {bad_card_id[-4:]}",
                "concept": "Prueba IDOR",
                "currency": "ARS",
                "payment_method": "credit_card",
                "card_id": bad_card_id,
            },
            headers=headers_b,
        )
        assert resp.status_code == 404
        assert resp.json()["error"]["code"] == "COMMON_NOT_FOUND"

    # Create valid template for user_b, then reject updating card_id to user_a's or unknown card
    tpl_b_resp = await client.post(
        "/api/v1/expense-templates",
        json={
            "name": "Plantilla B",
            "concept": "Gasto B",
            "currency": "ARS",
            "payment_method": "credit_card",
        },
        headers=headers_b,
    )
    assert tpl_b_resp.status_code == 201
    tpl_b_id = tpl_b_resp.json()["id"]

    for bad_card_id in (card_a_id, nonexistent_card_id):
        upd = await client.put(
            f"/api/v1/expense-templates/{tpl_b_id}",
            json={"card_id": bad_card_id},
            headers=headers_b,
        )
        assert upd.status_code == 404
        assert upd.json()["error"]["code"] == "COMMON_NOT_FOUND"

    # Soft-delete card_a as user_a, then user_a cannot bind the deleted card to a new template
    await client.post("/api/v1/auth/logout", headers=headers_b)
    login_a = await client.post(
        "/api/v1/auth/login",
        json={"email": "tpl_card_a@pag.ar", "password": "Password123!"},
    )
    assert login_a.status_code == 200
    headers_a = {CSRF_HEADER_NAME: login_a.cookies[CSRF_COOKIE_NAME]}

    del_card = await client.delete(f"/api/v1/cards/{card_a_id}", headers=headers_a)
    assert del_card.status_code == 204

    deleted_card_tpl = await client.post(
        "/api/v1/expense-templates",
        json={
            "name": "Plantilla Borrada",
            "concept": "Tarjeta borrada",
            "currency": "ARS",
            "payment_method": "credit_card",
            "card_id": card_a_id,
        },
        headers=headers_a,
    )
    assert deleted_card_tpl.status_code == 404
    assert deleted_card_tpl.json()["error"]["code"] == "COMMON_NOT_FOUND"
