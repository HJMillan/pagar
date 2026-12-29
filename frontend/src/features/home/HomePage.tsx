import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, CreditCard, Database, Globe, ShieldCheck, XCircle } from "lucide-react";
import { Link } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ROUTES } from "@/config/routes";
import { useAuthConfig, useCurrentUser } from "@/features/auth/useAuth";
import { apiClient } from "@/services/api/client";

const HIGHLIGHTS = [
  {
    icon: Globe,
    title: "ARS y USD según la ley argentina",
    description:
      "Calculá RG 5617, IVA digital e IIBB provincial sobre la cotización base del Banco Nación, sin doble cómputo.",
  },
  {
    icon: CreditCard,
    title: "Tarjetas, resúmenes y cuotas",
    description:
      "Cargá planes nuevos o ya en curso (por ejemplo 5/12) y confirmá cada resumen USD con la cotización real.",
  },
  {
    icon: ShieldCheck,
    title: "Tus datos, siempre aislados",
    description:
      "Cuentas independientes con cookies HttpOnly, CSRF y snapshot histórico inmutable de cada gasto.",
  },
] as const;

export function HomePage() {
  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/health");
      if (error || !data) {
        throw new Error("No se pudo conectar con la API.");
      }
      return data;
    },
  });

  const dbHealthQuery = useQuery({
    queryKey: ["health", "database"],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/health/database");
      if (error || !data) {
        throw new Error("No se pudo conectar con PostgreSQL.");
      }
      return data;
    },
  });

  const authConfigQuery = useAuthConfig();
  const currentUserQuery = useCurrentUser();

  const publicRegistrationEnabled = authConfigQuery.data?.public_registration_enabled === true;
  const isAuthenticated = Boolean(currentUserQuery.data);

  return (
    <div className="dark min-h-screen bg-background text-foreground">
      <header className="border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link to={ROUTES.home} className="text-lg font-semibold tracking-tight">
            pag<span className="text-muted-foreground">.ar</span>
          </Link>
          <nav className="flex items-center gap-3">
            {isAuthenticated ? (
              <Link to={ROUTES.dashboard}>
                <Button size="sm">
                  Ir al Dashboard
                  <ArrowRight data-icon="inline-end" />
                </Button>
              </Link>
            ) : (
              <>
                {publicRegistrationEnabled ? (
                  <Link to={ROUTES.register}>
                    <Button variant="ghost" size="sm">
                      Crear cuenta
                    </Button>
                  </Link>
                ) : null}
                <Link to={ROUTES.login}>
                  <Button size="sm">
                    Iniciar sesión
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-16 px-6 py-16 md:py-24">
        <section className="flex flex-col items-start gap-6">
          <Badge variant="secondary">Etapa 2 · Usuarios y autenticación seguros</Badge>
          <div className="flex max-w-3xl flex-col gap-4">
            <h1 className="text-4xl font-semibold tracking-tight md:text-6xl">
              Tus gastos en pesos y dólares, claros al centavo.
            </h1>
            <p className="text-base text-muted-foreground md:text-lg">
              Controlá cada consumo en ARS y USD con cotización histórica del Banco Nación,
              impuestos configurables por provincia y análisis mes a mes entre devengado y caja.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {isAuthenticated ? (
              <Link to={ROUTES.dashboard}>
                <Button size="lg">
                  Ir al Dashboard
                  <ArrowRight data-icon="inline-end" />
                </Button>
              </Link>
            ) : (
              <>
                <Link to={ROUTES.login}>
                  <Button size="lg">
                    Iniciar sesión
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                </Link>
                {publicRegistrationEnabled ? (
                  <Link to={ROUTES.register}>
                    <Button variant="outline" size="lg">
                      Crear cuenta
                    </Button>
                  </Link>
                ) : null}
              </>
            )}
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-3">
          {HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.title} className="bg-card/70">
                <CardHeader>
                  <div className="mb-2 flex size-10 items-center justify-center rounded-lg border border-border bg-secondary">
                    <Icon className="size-5 text-foreground" />
                  </div>
                  <CardTitle className="text-base">{item.title}</CardTitle>
                  <CardDescription>{item.description}</CardDescription>
                </CardHeader>
              </Card>
            );
          })}
        </section>

        <section aria-label="Estado del sistema">
          <Card>
            <CardHeader>
              <CardTitle>Estado de conexión</CardTitle>
              <CardDescription>
                Verificación en vivo de FastAPI y PostgreSQL desde el cliente OpenAPI generado.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/40 px-4 py-3">
                <div className="flex items-center gap-3">
                  <Globe className="size-4 text-muted-foreground" />
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">API Backend</span>
                    <span className="text-xs text-muted-foreground">/api/v1/health</span>
                  </div>
                </div>
                {healthQuery.isPending ? (
                  <Badge variant="outline">Verificando...</Badge>
                ) : healthQuery.isSuccess ? (
                  <Badge variant="success">
                    <CheckCircle2 className="size-3.5" />
                    Conectada ({healthQuery.data.version})
                  </Badge>
                ) : (
                  <Badge variant="destructive">
                    <XCircle className="size-3.5" />
                    Sin conexión
                  </Badge>
                )}
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/40 px-4 py-3">
                <div className="flex items-center gap-3">
                  <Database className="size-4 text-muted-foreground" />
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">PostgreSQL</span>
                    <span className="text-xs text-muted-foreground">/api/v1/health/database</span>
                  </div>
                </div>
                {dbHealthQuery.isPending ? (
                  <Badge variant="outline">Verificando...</Badge>
                ) : dbHealthQuery.isSuccess ? (
                  <Badge variant="success">
                    <CheckCircle2 className="size-3.5" />
                    Conectada
                  </Badge>
                ) : (
                  <Badge variant="destructive">
                    <XCircle className="size-3.5" />
                    Sin conexión
                  </Badge>
                )}
              </div>
            </CardContent>
          </Card>
        </section>
      </main>
    </div>
  );
}
