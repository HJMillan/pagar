import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { z } from "zod";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { CardContent, CardFooter } from "@/components/ui/card";
import { FieldError, fieldErrorProps } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toast";
import { ROUTES } from "@/config/routes";
import { AuthPageLayout } from "@/features/auth/AuthPageLayout";
import { newPasswordSchema, PASSWORDS_DIFFER } from "@/features/auth/newPassword";
import { usePasswordResetConfirm } from "@/features/auth/useAccount";
import { useLinkToken } from "@/features/auth/useLinkToken";
import { cn } from "@/lib/utils";

const resetSchema = z
  .object({ password: newPasswordSchema, repeated: z.string() })
  .refine((values) => values.password === values.repeated, {
    path: ["repeated"],
    message: PASSWORDS_DIFFER,
  });

type ResetFormValues = z.infer<typeof resetSchema>;

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const token = useLinkToken();
  const confirm = usePasswordResetConfirm();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetFormValues>({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: "", repeated: "" },
  });

  const askAgain = (
    <Link
      to={ROUTES.forgotPassword}
      className={cn(buttonVariants({ variant: "outline" }), "w-full")}
    >
      Pedir un enlace nuevo
    </Link>
  );

  if (!token) {
    return (
      <AuthPageLayout
        title="El enlace está incompleto"
        description="Abrilo de nuevo desde el email, o pedí uno nuevo."
      >
        <CardFooter>{askAgain}</CardFooter>
      </AuthPageLayout>
    );
  }

  const onSubmit = (values: ResetFormValues) =>
    confirm.mutate(
      { token, new_password: values.password },
      {
        onSuccess: (message) => {
          toast.success(message);
          navigate(ROUTES.login, { replace: true });
        },
      },
    );

  return (
    <AuthPageLayout
      title="Contraseña nueva"
      description="Al cambiarla se cierran todas tus sesiones abiertas."
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <CardContent className="flex flex-col gap-4">
          {confirm.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{confirm.error.message}</AlertDescription>
            </Alert>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor="reset-password">Contraseña nueva (mínimo 8 caracteres)</Label>
            <Input
              id="reset-password"
              type="password"
              autoComplete="new-password"
              {...fieldErrorProps("reset-password", errors.password)}
              {...register("password")}
            />
            <FieldError fieldId="reset-password" message={errors.password?.message} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="reset-repeated">Repetí la contraseña nueva</Label>
            <Input
              id="reset-repeated"
              type="password"
              autoComplete="new-password"
              {...fieldErrorProps("reset-repeated", errors.repeated)}
              {...register("repeated")}
            />
            <FieldError fieldId="reset-repeated" message={errors.repeated?.message} />
          </div>
        </CardContent>
        <CardFooter className="flex flex-col gap-3">
          <Button type="submit" className="w-full" disabled={confirm.isPending}>
            {confirm.isPending ? "Guardando..." : "Cambiar contraseña"}
          </Button>
          {confirm.isError ? askAgain : null}
        </CardFooter>
      </form>
    </AuthPageLayout>
  );
}
