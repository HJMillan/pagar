from httpx import AsyncClient

from app.core.observability import APP_VERSION


async def test_health_endpoint(client: AsyncClient) -> None:
    response = await client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.headers.get("X-Request-ID")
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "pag.ar-api"
    assert body["version"] == APP_VERSION


async def test_database_health_endpoint_real_postgres(client: AsyncClient) -> None:
    response = await client.get("/api/v1/health/database")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "connected"}


async def test_auth_config_endpoint(client: AsyncClient) -> None:
    response = await client.get("/api/v1/auth/config")

    assert response.status_code == 200
    body = response.json()
    assert isinstance(body["public_registration_enabled"], bool)


async def test_not_found_uses_standard_error_envelope(client: AsyncClient) -> None:
    response = await client.get("/api/v1/does-not-exist")

    assert response.status_code == 404
    body = response.json()
    assert body["error"]["code"] == "COMMON_NOT_FOUND"
    assert body["error"]["request_id"] == response.headers.get("X-Request-ID")
    assert isinstance(body["error"]["details"], dict)
