"""CLI seed script to create the initial admin user for pag.ar.

Usage:
    uv run python -m app.jobs.create_admin

Reads ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD, and ADMIN_PROVINCE (default AR-C)
from environment variables, or prompts interactively when missing.
"""

import asyncio
import getpass
import os
import sys

from app.core.config import get_settings
from app.core.database import async_session_factory
from app.core.errors import AppError
from app.services.auth_service import AuthService


def _read_value(env_name: str, prompt: str, *, secret: bool = False, default: str = "") -> str:
    value = os.getenv(env_name, "").strip()
    if value:
        return value
    if secret:
        return getpass.getpass(prompt).strip()
    raw = input(prompt).strip()
    return raw or default


async def _run() -> int:
    name = _read_value("ADMIN_NAME", "Nombre del administrador: ")
    email = _read_value("ADMIN_EMAIL", "Email del administrador: ")
    password = _read_value("ADMIN_PASSWORD", "Contraseña (mín. 8 caracteres): ", secret=True)
    province_code = _read_value(
        "ADMIN_PROVINCE", "Código de provincia [AR-C]: ", default="AR-C"
    ).upper()

    if not name or not email or len(password) < 8:
        print("Error: nombre, email y contraseña (mín. 8 caracteres) son obligatorios.")
        return 1

    settings = get_settings()
    async with async_session_factory() as db:
        service = AuthService(db, settings)
        try:
            user = await service.create_admin_user(
                name=name,
                email=email,
                password=password,
                province_code=province_code,
            )
        except AppError as exc:
            print(f"Error ({exc.code.value}): {exc.message}")
            return 1

    print(f"Administrador creado: {user.email} (id={user.id}, role={user.role})")
    return 0


def main() -> None:
    sys.exit(asyncio.run(_run()))


if __name__ == "__main__":
    main()
