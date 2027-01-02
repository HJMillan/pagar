import asyncio
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

from app.core.config import Settings

SMTP_TIMEOUT_SECONDS = 10


class EmailSendError(Exception):
    """The message was not accepted. It names the cause and never the recipient."""


class SmtpEmailSender:
    """Send plain text messages through any provider that offers SMTP."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    async def send(self, *, to: str, subject: str, body: str) -> None:
        if not self._settings.email_enabled:
            raise EmailSendError("SMTP_HOST or EMAIL_FROM is missing")
        message = EmailMessage()
        message["From"] = self._settings.email_from
        message["To"] = to
        message["Subject"] = subject
        message["Date"] = formatdate()
        message["Message-ID"] = make_msgid(domain=self._settings.app_domain)
        # Keeps out-of-office replies away
        message["Auto-Submitted"] = "auto-generated"
        message.set_content(body)
        try:
            # Its own thread: a slow server must not take the ones that check passwords
            await asyncio.to_thread(self._deliver, message)
        except (smtplib.SMTPException, OSError) as exc:
            # The original error can include the recipient's address
            raise EmailSendError(type(exc).__name__) from None

    def _deliver(self, message: EmailMessage) -> None:
        settings = self._settings
        address = (settings.smtp_host, settings.smtp_port)
        tls = ssl.create_default_context()
        if settings.smtp_security == "ssl":
            server = smtplib.SMTP_SSL(*address, timeout=SMTP_TIMEOUT_SECONDS, context=tls)
        else:
            server = smtplib.SMTP(*address, timeout=SMTP_TIMEOUT_SECONDS)
        with server:
            if settings.smtp_security == "starttls":
                server.starttls(context=tls)
            if settings.smtp_username:
                server.login(settings.smtp_username, settings.smtp_password)
            server.send_message(message)
