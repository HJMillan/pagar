import { Link } from "react-router-dom";

import { CheckmarkDraw } from "@/components/motion/CheckmarkDraw";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { CardContent, CardFooter } from "@/components/ui/card";
import { ROUTES } from "@/config/routes";
import { AuthPageLayout } from "@/features/auth/AuthPageLayout";
import { useEmailConfirmation } from "@/features/auth/useAccount";
import { useLinkToken } from "@/features/auth/useLinkToken";
import { cn } from "@/lib/utils";

export function VerifyEmailPage() {
  const token = useLinkToken();
  const confirmation = useEmailConfirmation(token);

  const error = !token
    ? "El enlace está incompleto. Abrilo de nuevo desde el email."
    : confirmation.error?.message;

  return (
    <AuthPageLayout title="Verificar email">
      <CardContent>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>
              {error} Podés pedir otro en Ajustes, en la pestaña Cuenta.
            </AlertDescription>
          </Alert>
        ) : (
          <p role="status" className="flex items-center gap-2 text-sm">
            {confirmation.isSuccess ? (
              <>
                <CheckmarkDraw className="text-success" />
                Listo, tu email quedó verificado.
              </>
            ) : (
              "Verificando..."
            )}
          </p>
        )}
      </CardContent>
      <CardFooter>
        <Link to={ROUTES.dashboard} className={cn(buttonVariants(), "w-full")}>
          Ir a pag.ar
        </Link>
      </CardFooter>
    </AuthPageLayout>
  );
}
