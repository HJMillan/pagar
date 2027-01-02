import { MailWarning } from "lucide-react";

import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { useSendVerification } from "@/features/auth/useAccount";
import { useAuthConfig, useCurrentUser } from "@/features/auth/useAuth";

function PendingVerification() {
  const { data: user } = useCurrentUser();
  const send = useSendVerification();

  if (!user || user.email_verified) return null;

  const handleSend = () =>
    send.mutate(undefined, {
      onSuccess: (message) => toast.success(message),
      onError: (error) => toast.error(error.message),
    });

  return (
    <section
      aria-label="Verificación de email"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm"
    >
      <p className="flex min-w-0 flex-1 basis-60 items-start gap-2">
        <MailWarning className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 wrap-anywhere">
          Verificá tu email ({user.email}): ahí te llega el enlace si olvidás la contraseña.
        </span>
      </p>
      <Button
        variant="outline"
        size="sm"
        onClick={handleSend}
        disabled={send.isPending || send.isSuccess}
      >
        {send.isPending ? "Enviando..." : send.isSuccess ? "Enlace enviado" : "Enviar enlace"}
      </Button>
    </section>
  );
}

/** Only when the app can send emails: without a provider there is no way to verify. */
export function VerifyEmailNotice() {
  const { data: config } = useAuthConfig();
  return config?.email_enabled ? <PendingVerification /> : null;
}
