import socketserver
import threading
from collections.abc import Iterator
from email import message_from_bytes, policy

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.observability import _scrub_event
from app.integrations.email_sender import EmailSendError, SmtpEmailSender


class _SmtpHandler(socketserver.StreamRequestHandler):
    """Just enough SMTP to receive one message."""

    def _reply(self, line: str) -> None:
        self.wfile.write(f"{line}\r\n".encode())

    def handle(self) -> None:
        self._reply("220 test")
        for raw in self.rfile:
            command = raw.decode().strip().upper()
            if command.startswith("RCPT") and "REJECTED@" in command:
                self._reply("550 no such user")
            elif command == "DATA":
                self._reply("354 go ahead")
                lines = []
                while (line := self.rfile.readline()) != b".\r\n":
                    lines.append(line)
                self.server.messages.append(b"".join(lines))  # type: ignore[attr-defined]
                self._reply("250 ok")
            elif command == "QUIT":
                self._reply("221 bye")
                return
            else:
                self._reply("250 ok")


@pytest.fixture
def smtp_server() -> Iterator[socketserver.TCPServer]:
    with socketserver.ThreadingTCPServer(("127.0.0.1", 0), _SmtpHandler) as server:
        server.messages = []  # type: ignore[attr-defined]
        threading.Thread(target=server.serve_forever, daemon=True).start()
        yield server
        server.shutdown()


def _settings(**values: object) -> Settings:
    return Settings(_env_file=None, **values)  # type: ignore[arg-type, call-arg]


async def test_sends_through_smtp(smtp_server) -> None:
    settings = _settings(
        smtp_host="127.0.0.1",
        smtp_port=smtp_server.server_address[1],
        smtp_security="none",
        email_from="pag.ar <no-responder@pag.ar>",
    )
    await SmtpEmailSender(settings).send(
        to="ana@example.com", subject="Elegí una contraseña", body="Hola, ñandú\n"
    )

    [raw] = smtp_server.messages
    message = message_from_bytes(raw, policy=policy.default)
    assert message["To"] == "ana@example.com"
    assert message["From"].addresses[0].addr_spec == "no-responder@pag.ar"
    assert message["Subject"] == "Elegí una contraseña"
    assert message.get_content().replace("\r\n", "\n") == "Hola, ñandú\n"


async def test_a_rejection_does_not_name_the_recipient(smtp_server) -> None:
    settings = _settings(
        smtp_host="127.0.0.1",
        smtp_port=smtp_server.server_address[1],
        smtp_security="none",
        email_from="no-responder@pag.ar",
    )
    with pytest.raises(EmailSendError) as error:
        await SmtpEmailSender(settings).send(to="rejected@example.com", subject="a", body="b")
    assert str(error.value) == "SMTPRecipientsRefused"
    assert error.value.__suppress_context__


async def test_never_sends_in_clear_when_the_server_has_no_tls(smtp_server) -> None:
    settings = _settings(
        smtp_host="127.0.0.1",
        smtp_port=smtp_server.server_address[1],
        email_from="no-responder@pag.ar",
    )
    with pytest.raises(EmailSendError, match="SMTPNotSupportedError"):
        await SmtpEmailSender(settings).send(to="ana@example.com", subject="a", body="b")
    assert smtp_server.messages == []


@pytest.mark.parametrize(
    ("values", "enabled"),
    [
        ({}, False),
        ({"smtp_host": "smtp.example.com"}, False),
        ({"email_from": "no-responder@pag.ar"}, False),
        ({"smtp_host": "smtp.example.com", "email_from": "no-responder@pag.ar"}, True),
    ],
)
def test_email_is_off_until_it_is_configured(values: dict[str, str], enabled: bool) -> None:
    assert _settings(**values).email_enabled is enabled


def test_production_rejects_email_without_encryption() -> None:
    with pytest.raises(ValidationError, match="SMTP_SECURITY"):
        _settings(
            env="production",
            jwt_secret="a" * 40,
            csrf_secret="b" * 40,
            cron_secret="c" * 40,
            database_url="postgresql://u:p@db:5432/x",
            frontend_origin="https://pag.ar",
            smtp_host="smtp.example.com",
            email_from="no-responder@pag.ar",
            smtp_security="none",
        )


def test_error_reports_hide_passwords_and_link_tokens() -> None:
    event = {"request": {"data": {"new_password": "x", "token": "y", "email": "z"}}}
    assert _scrub_event(event, {})["request"]["data"] == {
        "new_password": "[Filtered]",
        "token": "[Filtered]",
        "email": "z",
    }
