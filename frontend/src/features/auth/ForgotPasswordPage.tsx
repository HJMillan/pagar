import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CardContent, CardFooter } from "@/components/ui/card";
import { FieldError, fieldErrorProps } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthPageLayout } from "@/features/auth/AuthPageLayout";
import { usePasswordResetRequest } from "@/features/auth/useAccount";

const forgotSchema = z.object({
  email: z.string().trim().max(255).email("Ingresá un email válido."),
});

type ForgotFormValues = z.infer<typeof forgotSchema>;

export function ForgotPasswordPage() {
  const request = usePasswordResetRequest();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotFormValues>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: "" },
  });

  if (request.isSuccess) {
    return (
      <AuthPageLayout title="Revisá tu email" description={request.data}>
        <CardContent className="text-sm text-muted-foreground">
          Si no lo ves en unos minutos, buscalo en la carpeta de spam.
        </CardContent>
        <CardFooter>
          <Button variant="outline" className="w-full" onClick={() => request.reset()}>
            Probar con otro email
          </Button>
        </CardFooter>
      </AuthPageLayout>
    );
  }

  return (
    <AuthPageLayout
      title="Recuperar contraseña"
      description="Te enviamos un enlace para elegir una contraseña nueva."
    >
      <form onSubmit={handleSubmit(({ email }) => request.mutate(email))} noValidate>
        <CardContent className="flex flex-col gap-4">
          {request.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{request.error.message}</AlertDescription>
            </Alert>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor="forgot-email">Email</Label>
            <Input
              id="forgot-email"
              type="email"
              autoComplete="email"
              placeholder="tu@email.com"
              {...fieldErrorProps("forgot-email", errors.email)}
              {...register("email")}
            />
            <FieldError fieldId="forgot-email" message={errors.email?.message} />
          </div>
        </CardContent>
        <CardFooter>
          <Button type="submit" className="w-full" disabled={request.isPending}>
            {request.isPending ? "Enviando..." : "Enviar enlace"}
          </Button>
        </CardFooter>
      </form>
    </AuthPageLayout>
  );
}
