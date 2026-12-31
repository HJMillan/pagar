from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import set_clock_provider
from app.core.config import get_settings
from app.core.security import CSRF_COOKIE_NAME, CSRF_HEADER_NAME, REFRESH_COOKIE_NAME
from app.models.auth import LoginAttempt, RefreshToken
from app.models.category import Category
from app.models.charge_rule import ChargeRule
from app.models.user import UserSettings
from app.services.auth_service import AuthService


async def test_list_provinces_is_public_and_returns_all_24(client: AsyncClient) -> None:
    response = await client.get("/api/v1/charge-rules/provinces")
    assert response.status_code == 200
    provinces = response.json()
    assert len(provinces) == 24
    codes = {p["code"] for p in provinces}
    assert "AR-C" in codes
    assert "AR-S" in codes


async def test_register_disabled_returns_403(client: AsyncClient, monkeypatch) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "allow_public_registration", False)

    response = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "Closed User",
            "email": "closed@pag.ar",
            "password": "Password123!",
            "province_code": "AR-C",
        },
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "AUTH_REGISTRATION_DISABLED"


async def test_register_enabled_seeds_categories_rules_and_settings(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "allow_public_registration", True)

    response = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "Jesús",
            "email": "jesus@pag.ar",
            "password": "Password123!",
            "province_code": "AR-S",
        },
    )

    assert response.status_code == 201
    user_data = response.json()
    assert user_data["email"] == "jesus@pag.ar"
    assert user_data["role"] == "user"
    assert "access_token" in response.cookies
    assert "refresh_token" in response.cookies
    assert CSRF_COOKIE_NAME in response.cookies

    set_cookie_headers = response.headers.get_list("set-cookie")
    access_cookie_header = next(h for h in set_cookie_headers if h.startswith("access_token="))
    refresh_cookie_header = next(h for h in set_cookie_headers if h.startswith("refresh_token="))
    assert "httponly" in access_cookie_header.lower()
    assert "httponly" in refresh_cookie_header.lower()

    categories = (await db_session.execute(select(Category))).scalars().all()
    rules = (await db_session.execute(select(ChargeRule))).scalars().all()
    assert len(categories) == 10
    assert len(rules) == 3
    iibb = next(rule for rule in rules if rule.code == "IIBB_DIGITAL")
    assert str(iibb.percentage) == "3.00"
    user_settings = (await db_session.execute(select(UserSettings))).scalar_one()
    assert user_settings.province_code == "AR-S"


async def test_create_admin_and_login_flow_with_rate_limit(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "allow_public_registration", False)

    service = AuthService(db_session, settings)
    admin = await service.create_admin_user(
        name="Admin",
        email="admin@pag.ar",
        password="AdminPassword123!",
        province_code="AR-C",
    )
    assert admin.role == "admin"

    base_time = datetime(2026, 12, 29, 10, 0, 0, tzinfo=UTC)
    set_clock_provider(lambda: base_time)

    # 5 failed consecutive attempts lock the login for 15 minutes
    for _ in range(5):
        resp = await client.post(
            "/api/v1/auth/login",
            json={"email": "admin@pag.ar", "password": "wrong-password"},
        )
        assert resp.status_code == 401
        assert resp.json()["error"]["code"] == "AUTH_INVALID_CREDENTIALS"

    attempt = (await db_session.execute(select(LoginAttempt))).scalar_one()
    assert attempt.failed_count == 5
    assert attempt.locked_until is not None

    # 6th attempt even with correct password must be blocked with 429
    blocked = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@pag.ar", "password": "AdminPassword123!"},
    )
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "AUTH_RATE_LIMITED"

    # Advance clock past 15-minute lock window
    set_clock_provider(lambda: base_time + timedelta(minutes=16))
    ok = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@pag.ar", "password": "AdminPassword123!"},
    )
    assert ok.status_code == 200
    assert ok.json()["email"] == "admin@pag.ar"
    assert ok.json()["role"] == "admin"


async def test_csrf_protection_blocks_missing_token_and_bad_origin(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "frontend_origin", "http://localhost:8088")

    service = AuthService(db_session, settings)
    await service.create_admin_user(
        name="Admin",
        email="csrf@pag.ar",
        password="AdminPassword123!",
    )

    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "csrf@pag.ar", "password": "AdminPassword123!"},
        headers={"Origin": "http://localhost:8088"},
    )
    assert login_resp.status_code == 200
    csrf_token = login_resp.cookies[CSRF_COOKIE_NAME]

    # Missing X-CSRF-Token
    missing_csrf = await client.patch(
        "/api/v1/settings",
        json={"theme": "dark"},
        headers={"Origin": "http://localhost:8088"},
    )
    assert missing_csrf.status_code == 403
    assert missing_csrf.json()["error"]["code"] == "AUTH_CSRF_INVALID"

    # Bad Origin
    bad_origin = await client.patch(
        "/api/v1/settings",
        json={"theme": "dark"},
        headers={
            "Origin": "https://evil.example",
            CSRF_HEADER_NAME: csrf_token,
        },
    )
    assert bad_origin.status_code == 403
    assert bad_origin.json()["error"]["code"] == "AUTH_CSRF_INVALID"

    # Valid CSRF + Origin
    valid = await client.patch(
        "/api/v1/settings",
        json={"theme": "dark", "province_code": "AR-X"},
        headers={
            "Origin": "http://localhost:8088",
            CSRF_HEADER_NAME: csrf_token,
        },
    )
    assert valid.status_code == 200
    assert valid.json()["theme"] == "dark"
    assert valid.json()["province_code"] == "AR-X"


async def test_refresh_token_rotation_reuse_detection_and_logout(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    settings = get_settings()
    service = AuthService(db_session, settings)
    await service.create_admin_user(
        name="Admin",
        email="rotate@pag.ar",
        password="AdminPassword123!",
    )

    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "rotate@pag.ar", "password": "AdminPassword123!"},
    )
    assert login_resp.status_code == 200
    old_refresh = login_resp.cookies[REFRESH_COOKIE_NAME]
    csrf_token = login_resp.cookies[CSRF_COOKIE_NAME]

    # First refresh rotates the token
    refresh_resp = await client.post(
        "/api/v1/auth/refresh",
        headers={CSRF_HEADER_NAME: csrf_token},
    )
    assert refresh_resp.status_code == 200
    new_refresh = refresh_resp.cookies[REFRESH_COOKIE_NAME]
    new_csrf = refresh_resp.cookies[CSRF_COOKIE_NAME]
    assert new_refresh != old_refresh

    # Reusing the old rotated token fails and revokes active tokens
    client.cookies.clear()
    client.cookies.set(REFRESH_COOKIE_NAME, old_refresh, path="/api/v1/auth")
    client.cookies.set(CSRF_COOKIE_NAME, new_csrf, path="/")
    reuse_resp = await client.post(
        "/api/v1/auth/refresh",
        headers={CSRF_HEADER_NAME: new_csrf},
    )
    assert reuse_resp.status_code == 401
    assert reuse_resp.json()["error"]["code"] == "AUTH_UNAUTHORIZED"

    active_tokens = (
        await db_session.execute(select(RefreshToken).where(RefreshToken.revoked_at.is_(None)))
    ).scalars().all()
    assert len(active_tokens) == 0

    # Login again and test logout revocation
    client.cookies.clear()
    login2 = await client.post(
        "/api/v1/auth/login",
        json={"email": "rotate@pag.ar", "password": "AdminPassword123!"},
    )
    assert login2.status_code == 200
    csrf2 = login2.cookies[CSRF_COOKIE_NAME]
    logout_resp = await client.post(
        "/api/v1/auth/logout",
        headers={CSRF_HEADER_NAME: csrf2},
    )
    assert logout_resp.status_code == 200

    me_after = await client.get("/api/v1/auth/me")
    assert me_after.status_code == 401


async def test_forged_unsigned_csrf_token_is_rejected(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "frontend_origin", "http://localhost:8088")
    service = AuthService(db_session, settings)
    await service.create_admin_user(
        name="Admin",
        email="hmac@pag.ar",
        password="AdminPassword123!",
    )
    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "hmac@pag.ar", "password": "AdminPassword123!"},
        headers={"Origin": "http://localhost:8088"},
    )
    assert login_resp.status_code == 200

    forged = "attacker-unsigned-token"
    client.cookies.set(CSRF_COOKIE_NAME, forged, path="/")
    resp = await client.patch(
        "/api/v1/settings",
        json={"theme": "light"},
        headers={"Origin": "http://localhost:8088", CSRF_HEADER_NAME: forged},
    )
    assert resp.status_code == 403
    assert resp.json()["error"]["code"] == "AUTH_CSRF_INVALID"


async def test_production_app_hides_docs_and_openapi_and_restricts_cors(monkeypatch) -> None:
    from fastapi.middleware.cors import CORSMiddleware

    from app.core.config import Settings
    from app.main import create_app

    prod_settings = Settings(
        env="production",
        jwt_secret="prod-jwt-secret-value-at-least-32-bytes",
        csrf_secret="prod-csrf-secret-value-at-least-32-bytes",
        cron_secret="prod-cron-secret-value-at-least-32-bytes",
        frontend_origin="https://pag.ar",
    )
    monkeypatch.setattr("app.main.get_settings", lambda: prod_settings)
    prod_app = create_app()

    assert prod_app.openapi_url is None
    assert prod_app.docs_url is None

    cors_mw = next(m for m in prod_app.user_middleware if m.cls is CORSMiddleware)
    assert cors_mw.kwargs["allow_methods"] == ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
    assert cors_mw.kwargs["allow_headers"] == ["Content-Type", "X-CSRF-Token", "Authorization"]
    assert "*" not in cors_mw.kwargs["allow_methods"]
    assert "*" not in cors_mw.kwargs["allow_headers"]


async def test_postgres_rate_limit_blocks_and_resets_after_window(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "allow_public_registration", True)
    monkeypatch.setattr(settings, "rate_limit_register_max", 2)
    monkeypatch.setattr(settings, "rate_limit_register_window_seconds", 300)

    t0 = datetime(2026, 12, 30, 12, 0, tzinfo=UTC)
    set_clock_provider(lambda: t0)

    for idx in range(2):
        resp = await client.post(
            "/api/v1/auth/register",
            json={
                "name": f"Rate User {idx}",
                "email": f"rate{idx}@pag.ar",
                "password": "Password123!",
                "province_code": "AR-C",
            },
            headers={"X-Forwarded-For": "198.51.100.10"},
        )
        assert resp.status_code == 201

    blocked = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "Rate User Blocked",
            "email": "rate-blocked@pag.ar",
            "password": "Password123!",
            "province_code": "AR-C",
        },
        headers={"X-Forwarded-For": "198.51.100.10"},
    )
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "AUTH_RATE_LIMITED"
    assert blocked.json()["error"]["details"]["retry_after_seconds"] >= 1

    # Advancing clock past the window resets the PostgreSQL bucket
    set_clock_provider(lambda: t0 + timedelta(seconds=301))
    after_window = await client.post(
        "/api/v1/auth/register",
        json={
            "name": "Rate User After",
            "email": "rate-after@pag.ar",
            "password": "Password123!",
            "province_code": "AR-C",
        },
        headers={"X-Forwarded-For": "198.51.100.10"},
    )
    assert after_window.status_code == 201
