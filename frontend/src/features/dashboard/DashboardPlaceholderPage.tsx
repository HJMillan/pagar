import { useQuery } from "@tanstack/react-query";
import { Settings } from "lucide-react";
import { Link } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ROUTES } from "@/config/routes";
import { AUTH_QUERY_KEYS, useCurrentUser } from "@/features/auth/useAuth";
import { apiClient } from "@/services/api/client";

export function DashboardPlaceholderPage() {
  const { data: user } = useCurrentUser();
  const settingsQuery = useQuery({
    queryKey: AUTH_QUERY_KEYS.settings,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/settings");
      if (error || !data) {
        throw new Error("No se pudieron cargar los ajustes.");
      }
      return data;
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Hola, {user?.name ?? "usuario"}
          </h1>
          <p className="text-sm text-muted-foreground">
            Sesión segura iniciada. Los módulos de gastos, cambio y cuotas se suman en las próximas etapas.
          </p>
        </div>
        <Badge variant="secondary">{user?.role === "admin" ? "Administrador" : "Usuario"}</Badge>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Tu cuenta</CardTitle>
            <CardDescription>Identidad y aislamiento multiusuario activo.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Email</span>
              <span className="font-medium">{user?.email}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Rol</span>
              <span className="font-medium">{user?.role}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Preferencias activas</CardTitle>
            <CardDescription>Configuración base aplicada a tus cálculos.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {settingsQuery.data ? (
              <>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Moneda por defecto</span>
                  <span className="font-medium">{settingsQuery.data.default_currency}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Cotización BNA</span>
                  <span className="font-medium">
                    {settingsQuery.data.default_quote_kind} · {settingsQuery.data.default_rate_side}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Provincia (IIBB)</span>
                  <span className="font-medium">{settingsQuery.data.province_code}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Vista por defecto</span>
                  <span className="font-medium">
                    {settingsQuery.data.default_dashboard_view === "accrual"
                      ? "Devengado"
                      : "Caja"}
                  </span>
                </div>
              </>
            ) : (
              <span className="text-muted-foreground">Cargando preferencias...</span>
            )}
          </CardContent>
          <CardFooter>
            <Link to={ROUTES.settings}>
              <Button variant="outline" size="sm">
                <Settings data-icon="inline-start" />
                Editar ajustes
              </Button>
            </Link>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
