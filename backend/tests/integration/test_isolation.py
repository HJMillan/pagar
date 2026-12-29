import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.deps import require_admin
from app.core.errors import AppError
from app.core.security import CSRF_COOKIE_NAME, CSRF_HEADER_NAME
from app.repositories.user_repository import UserRepository
from app.services.auth_service import AuthService


async def test_users_are_strictly_isolated(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "allow_public_registration", True)

    # Register user_a
    reg_a = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "User A",
            "email": "user_a@pag.ar",
            "password": "Password123!",
            "province_code": "AR-C",
        },
    )
    assert reg_a.status_code == 201
    cats_a_resp = await client.get("/api/v1/categories")
    assert cats_a_resp.status_code == 200
    cats_a = cats_a_resp.json()
    assert len(cats_a) == 10
    cat_a_id = cats_a[0]["id"]
    csrf_a = reg_a.cookies[CSRF_COOKIE_NAME]

    # Logout user_a and register user_b
    await client.post("/api/v1/auth/logout", headers={CSRF_HEADER_NAME: csrf_a})
    reg_b = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "User B",
            "email": "user_b@pag.ar",
            "password": "Password123!",
            "province_code": "AR-S",
        },
    )
    assert reg_b.status_code == 201
    csrf_b = reg_b.cookies[CSRF_COOKIE_NAME]

    # user_b cannot read user_a's category -> 404 COMMON_NOT_FOUND
    cross_cat = await client.get(f"/api/v1/categories/{cat_a_id}")
    assert cross_cat.status_code == 404
    assert cross_cat.json()["error"]["code"] == "COMMON_NOT_FOUND"

    # user_b sees only their own categories (zero overlap in IDs)
    cats_b = (await client.get("/api/v1/categories")).json()
    assert len(cats_b) == 10
    ids_a = {item["id"] for item in cats_a}
    ids_b = {item["id"] for item in cats_b}
    assert ids_a.isdisjoint(ids_b)

    # user_b sees only their own settings (AR-S) and updating them does not touch user_a (AR-C)
    settings_b = (await client.get("/api/v1/settings")).json()
    assert settings_b["province_code"] == "AR-S"
    patch_b = await client.patch(
        "/api/v1/settings",
        json={"default_currency": "USD"},
        headers={CSRF_HEADER_NAME: csrf_b},
    )
    assert patch_b.status_code == 200
    assert patch_b.json()["default_currency"] == "USD"

    await client.post("/api/v1/auth/logout", headers={CSRF_HEADER_NAME: csrf_b})
    await client.post(
        "/api/v1/auth/login",
        json={"email": "user_a@pag.ar", "password": "Password123!"},
    )
    settings_a = (await client.get("/api/v1/settings")).json()
    assert settings_a["province_code"] == "AR-C"
    assert settings_a["default_currency"] == "ARS"

    # Regular user is rejected by require_admin guard
    user_repo = UserRepository(db_session)
    user_a_obj = await user_repo.get_by_email("user_a@pag.ar")
    assert user_a_obj is not None
    with pytest.raises(AppError) as exc_info:
        await require_admin(user_a_obj)
    assert exc_info.value.status_code == 403
    assert exc_info.value.code.value == "AUTH_FORBIDDEN"

    # Admin passes require_admin guard
    service = AuthService(db_session, settings)
    admin_obj = await service.create_admin_user(
        name="Admin",
        email="admin_guard@pag.ar",
        password="AdminPassword123!",
    )
    assert await require_admin(admin_obj) is admin_obj
