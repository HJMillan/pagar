"""CLI check for the email settings of pag.ar.

Usage:
    uv run python -m app.jobs.send_test_email you@example.com
"""

import asyncio
import sys

from app.core.config import get_settings
from app.integrations.email_sender import EmailSendError, SmtpEmailSender


async def _run(to: str) -> int:
    settings = get_settings()
    missing = [
        name
        for name, value in (("SMTP_HOST", settings.smtp_host), ("EMAIL_FROM", settings.email_from))
        if not value.strip()
    ]
    if missing:
        print(f"Falta configurar: {', '.join(missing)}", file=sys.stderr)
        return 1
    try:
        await SmtpEmailSender(settings).send(
            to=to,
            subject="Prueba de envío de pag.ar",
            body="Si leés este mensaje, el envío de emails de pag.ar funciona.\n",
        )
    except EmailSendError as exc:
        print(f"El proveedor no aceptó el mensaje: {exc}", file=sys.stderr)
        return 1
    print("Mensaje enviado. Revisá la bandeja de entrada y la de spam.")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(asyncio.run(_run(sys.argv[1])))
