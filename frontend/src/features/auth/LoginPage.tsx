import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowLeft, ArrowRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { z } from "zod";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FieldError, fieldErrorProps } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ROUTES } from "@/config/routes";
import { useAuthConfig, useCurrentUser, useLoginMutation } from "@/features/auth/useAuth";

const loginSchema = z.object({
  email: z.string().trim().max(255).email("Ingresá un email válido."),
  password: z.string().min(1, "Ingresá tu contraseña.").max(128),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const prefersReduced = useReducedMotion();
  const { data: user } = useCurrentUser();
  const authConfig = useAuthConfig();
  const loginMutation = useLoginMutation();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  if (user) {
    return <Navigate to={ROUTES.dashboard} replace />;
  }

  const onSubmit = async (values: LoginFormValues) => {
    try {
      await loginMutation.mutateAsync(values);
      navigate(ROUTES.dashboard, { replace: true });
    } catch {
      // Displayed via loginMutation.error
    }
  };

  const emailEnabled = authConfig.data?.email_enabled === true;
  const publicRegistrationEnabled = authConfig.data?.public_registration_enabled === true;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-6 py-12 text-foreground">
      <motion.div
        initial={prefersReduced ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={prefersReduced ? { duration: 0 } : { duration: 0.18 }}
        className="flex w-full max-w-md flex-col gap-6"
      >
        <div className="flex items-center justify-between">
          <Link to={ROUTES.home} className="text-lg font-semibold tracking-tight">
            pag<span className="text-muted-foreground">.ar</span>
          </Link>
          <Link to={ROUTES.home} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            <ArrowLeft data-icon="inline-start" />
            Inicio
          </Link>
        </div>

        <Card>
          <CardHeader>
            <CardTitle as="h1">Iniciar sesión</CardTitle>
            <CardDescription>
              Ingresá con tu cuenta para gestionar tus gastos en ARS y USD.
            </CardDescription>
          </CardHeader>
          <form onSubmit={handleSubmit(onSubmit)} noValidate>
            <CardContent className="flex flex-col gap-4">
              {loginMutation.isError ? (
                <Alert variant="destructive">
                  <AlertDescription className="flex items-center gap-2">
                    <AlertCircle className="size-4 shrink-0" />
                    <span>{loginMutation.error.message}</span>
                  </AlertDescription>
                </Alert>
              ) : null}

              <div className="flex flex-col gap-2">
                <Label htmlFor="login-email">Email</Label>
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="tu@email.com"
                  {...fieldErrorProps("login-email", errors.email)}
                  {...register("email")}
                />
                <FieldError fieldId="login-email" message={errors.email?.message} />
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="login-password">Contraseña</Label>
                <Input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  {...fieldErrorProps("login-password", errors.password)}
                  {...register("password")}
                />
                <FieldError fieldId="login-password" message={errors.password?.message} />
                {emailEnabled ? (
                  <Link
                    to={ROUTES.forgotPassword}
                    className="self-start py-1 text-sm text-foreground underline underline-offset-4"
                  >
                    ¿Olvidaste tu contraseña?
                  </Link>
                ) : null}
              </div>
            </CardContent>
            <CardFooter className="flex flex-col gap-3">
              <Button type="submit" className="w-full" disabled={loginMutation.isPending}>
                {loginMutation.isPending ? "Ingresando..." : "Iniciar sesión"}
                <ArrowRight data-icon="inline-end" />
              </Button>
              {publicRegistrationEnabled ? (
                <p className="text-center text-sm text-muted-foreground">
                  ¿No tenés cuenta?{" "}
                  <Link to={ROUTES.register} className="text-foreground underline underline-offset-4">
                    Crear cuenta
                  </Link>
                </p>
              ) : null}
            </CardFooter>
          </form>
        </Card>
        <Link
          to={ROUTES.help}
          className="self-center py-1 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Ayuda
        </Link>
      </motion.div>
    </main>
  );
}
