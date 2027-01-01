"""Slow work must not run on the event loop: it would freeze every other request."""

import threading
from collections.abc import Callable
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.services import auth_service, report_service
from app.services.auth_service import AuthService

PASSWORD = "StrongPassword123!"


def record_thread(
    monkeypatch: pytest.MonkeyPatch, module: Any, name: str
) -> list[threading.Thread]:
    original: Callable[..., Any] = getattr(module, name)
    threads: list[threading.Thread] = []

    def spy(*args: Any, **kwargs: Any) -> Any:
        threads.append(threading.current_thread())
        return original(*args, **kwargs)

    monkeypatch.setattr(module, name, spy)
    return threads


async def test_passwords_and_reports_run_in_another_thread(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    hashing = record_thread(monkeypatch, auth_service, "hash_password")
    verifying = record_thread(monkeypatch, auth_service, "verify_password")
    excel = record_thread(monkeypatch, report_service, "build_monthly_excel")
    pdf = record_thread(monkeypatch, report_service, "build_monthly_pdf")

    await AuthService(db_session, get_settings()).create_admin_user(
        name="User", email="threads@pag.ar", password=PASSWORD
    )
    for email in ("nobody@pag.ar", "threads@pag.ar"):
        await client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    for extension in ("xlsx", "pdf"):
        report = await client.get(f"/api/v1/reports/monthly.{extension}?year=2026&month=12")
        assert report.status_code == 200

    assert [len(calls) for calls in (hashing, verifying, excel, pdf)] == [1, 2, 1, 1]
    main = threading.main_thread()
    assert all(thread is not main for thread in [*hashing, *verifying, *excel, *pdf])
