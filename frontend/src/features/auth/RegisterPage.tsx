import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowLeft, ArrowRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { z } from "zod";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageSectionSkeleton } from "@/components/ui/skeleton";
import { ROUTES } from "@/config/routes";
import {
  useAuthConfig,
  useCurrentUser,
  useProvinces,
  useRegisterMutation,
} from "@/features/auth/useAuth";

const registerSchema = z.object({
  name: z.string().trim().min(1, "Ingresá tu nombre.").max(120),
  email: z.string().trim().max(255).email("Ingresá un email válido."),
  password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres.").max(128),
  province_code: z.string().min(4, "Seleccioná tu provincia.").max(10),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

const SELECT_CLASS_NAME =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function RegisterPage() {
  const navigate = useNavigate();
  const prefersReduced = useReducedMotion();
  const { data: user } = useCurrentUser();
  const authConfig = useAuthConfig();
  const provincesQuery = useProvinces();
  const registerMutation = useRegisterMutation();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
      province_code: "AR-C",
    },
  });

  if (user) {
    return <Navigate to={ROUTES.dashboard} replace />;
  }

  const publicRegistrationEnabled = authConfig.data?.public_registration_enabled === true;
  const provinces = provincesQuery.data ?? [];

  const onSubmit = async (values: RegisterFormValues) => {
    try {
      await registerMutation.mutateAsync(values);
      navigate(ROUTES.dashboard, { replace: true });
    } catch {
      // Displayed via registerMutation.error
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-6 py-12 text-foreground">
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
          <Link to={ROUTES.home}>
            <Button variant="ghost" size="sm">
              <ArrowLeft data-icon="inline-start" />
              Inicio
            </Button>
          </Link>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Crear cuenta</CardTitle>
            <CardDescription>
              {authConfig.isPending
                ? "Verificando disponibilidad del registro..."
                : publicRegistrationEnabled
                  ? "Creá tu cuenta independiente en pag.ar."
                  : "El registro público se encuentra deshabilitado en este momento."}
            </CardDescription>
          </CardHeader>

          {authConfig.isPending ? (
            <CardContent>
              <PageSectionSkeleton rows={2} label="Verificando disponibilidad del registro..." />
            </CardContent>
          ) : !publicRegistrationEnabled ? (
            <CardFooter>
              <Link to={ROUTES.login} className="w-full">
                <Button variant="outline" className="w-full">
                  Ir a iniciar sesión
                </Button>
              </Link>
            </CardFooter>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} noValidate>
              <CardContent className="flex flex-col gap-4">
                {registerMutation.isError ? (
                  <Alert variant="destructive">
                    <AlertDescription className="flex items-center gap-2">
                      <AlertCircle className="size-4 shrink-0" />
                      <span>{registerMutation.error.message}</span>
                    </AlertDescription>
                  </Alert>
                ) : null}

                <div className="flex flex-col gap-2">
                  <Label htmlFor="register-name">Nombre</Label>
                  <Input
                    id="register-name"
                    type="text"
                    autoComplete="name"
                    aria-invalid={Boolean(errors.name)}
                    {...register("name")}
                  />
                  {errors.name ? (
                    <p className="text-xs text-destructive">{errors.name.message}</p>
                  ) : null}
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="register-email">Email</Label>
                  <Input
                    id="register-email"
                    type="email"
                    autoComplete="email"
                    aria-invalid={Boolean(errors.email)}
                    {...register("email")}
                  />
                  {errors.email ? (
                    <p className="text-xs text-destructive">{errors.email.message}</p>
                  ) : null}
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="register-password">Contraseña</Label>
                  <Input
                    id="register-password"
                    type="password"
                    autoComplete="new-password"
                    aria-invalid={Boolean(errors.password)}
                    {...register("password")}
                  />
                  {errors.password ? (
                    <p className="text-xs text-destructive">{errors.password.message}</p>
                  ) : null}
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="register-province">Provincia (referencia IIBB)</Label>
                  <select
                    id="register-province"
                    className={SELECT_CLASS_NAME}
                    aria-invalid={Boolean(errors.province_code)}
                    {...register("province_code")}
                  >
                    {provinces.length > 0 ? (
                      provinces.map((province) => (
                        <option key={province.code} value={province.code}>
                          {province.name} ({province.default_iibb_percentage}%)
                        </option>
                      ))
                    ) : (
                      <option value="AR-C">
                        Ciudad Autónoma de Buenos Aires (CABA) (2.00%)
                      </option>
                    )}
                  </select>
                  <p className="text-xs text-muted-foreground">
                    Se usa para crear tus reglas iniciales de IIBB digital; podés editarlas luego en
                    Ajustes.
                  </p>
                  {errors.province_code ? (
                    <p className="text-xs text-destructive">{errors.province_code.message}</p>
                  ) : null}
                </div>
              </CardContent>
              <CardFooter className="flex flex-col gap-3">
                <Button type="submit" className="w-full" disabled={registerMutation.isPending}>
                  {registerMutation.isPending ? "Creando cuenta..." : "Crear cuenta"}
                  <ArrowRight data-icon="inline-end" />
                </Button>
                <p className="text-center text-sm text-muted-foreground">
                  ¿Ya tenés cuenta?{" "}
                  <Link to={ROUTES.login} className="text-foreground underline underline-offset-4">
                    Iniciar sesión
                  </Link>
                </p>
              </CardFooter>
            </form>
          )}
        </Card>
      </motion.div>
    </div>
  );
}
