from app.core.config import Settings
from app.core.observability import capture_exception
from app.core.security import create_email_verification_token, create_password_reset_token
from app.integrations.email_sender import EmailSendError, SmtpEmailSender
from app.models.user import User


class AccountEmails:
    """Write and send the messages about an account.

    They never include the person's name: whoever registers a foreign address chooses it, and
    could use it to send their own text from our domain.
    """

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._sender = SmtpEmailSender(settings)

    def _link(self, path: str, token: str) -> str:
        # After "#" the token never reaches a server, so it is not left in any access log
        return f"{self._settings.frontend_origin.rstrip('/')}{path}#token={token}"

    async def send_password_reset(self, user: User) -> None:
        link = self._link("/reset-password", create_password_reset_token(user, self._settings))
        await self._sender.send(
            to=user.email,
            subject="Elegí una contraseña nueva en pag.ar",
            body=(
                "Hola:\n\n"
                "Pediste cambiar tu contraseña de pag.ar. Elegí una nueva desde este enlace:\n\n"
                f"{link}\n\n"
                "Sirve una sola vez y vence en "
                f"{self._settings.password_reset_expire_minutes} minutos.\n\n"
                "Si no fuiste vos, ignorá este mensaje: tu contraseña sigue igual.\n\n"
                "pag.ar\n"
            ),
        )

    async def send_verification(self, user: User) -> None:
        link = self._link("/verify-email", create_email_verification_token(user, self._settings))
        await self._sender.send(
            to=user.email,
            subject="Verificá tu email en pag.ar",
            body=(
                "Hola:\n\n"
                "Confirmá que esta dirección es tuya desde este enlace:\n\n"
                f"{link}\n\n"
                f"Vence en {self._settings.email_verification_expire_hours} horas.\n\n"
                "Si no creaste una cuenta en pag.ar, ignorá este mensaje.\n\n"
                "pag.ar\n"
            ),
        )

    async def try_send_verification(self, user: User) -> None:
        """Send it if there is a provider. A failure is recorded and does not stop the caller."""
        if not self._settings.email_enabled:
            return
        try:
            await self.send_verification(user)
        except EmailSendError as exc:
            capture_exception(exc, tags={"email": "verification"})
