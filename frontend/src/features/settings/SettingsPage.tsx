import { useEffect, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Save } from "lucide-react";
import { useForm } from "react-hook-form";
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
import { toast } from "@/components/ui/toast";
import { AUTH_QUERY_KEYS } from "@/features/auth/useAuth";
import { CategoriesTab } from "@/features/settings/CategoriesTab";
import { ChargeRulesTab } from "@/features/settings/ChargeRulesTab";
import { TagsTab } from "@/features/settings/TagsTab";
import { cn } from "@/lib/utils";
import { apiClient, extractApiErrorMessage } from "@/services/api/client";
import { applyThemeWithWipe } from "@/utils/theme";

const settingsSchema = z.object({
  name: z.string().min(1, "Ingresá tu nombre.").max(120),
  default_currency: z.enum(["ARS", "USD"]),
  default_quote_kind: z.enum(["billete", "divisa"]),
  default_rate_side: z.enum(["buy", "sell"]),
  province_code: z.string().min(4),
  theme: z.enum(["light", "dark", "system"]),
  default_dashboard_view: z.enum(["accrual", "cash"]),
});

type SettingsFormValues = z.infer<typeof settingsSchema>;

const SELECT_CLASS_NAME =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function SettingsPage() {
  const queryClient = useQueryClient();
  const themeFieldRef = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState<
    "preferences" | "categories" | "tags" | "charge-rules"
  >("preferences");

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

  const provincesQuery = useQuery({
    queryKey: AUTH_QUERY_KEYS.provinces,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/charge-rules/provinces");
      if (error || !data) {
        throw new Error("No se pudieron cargar las provincias.");
      }
      return data;
    },
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      name: "",
      default_currency: "ARS",
      default_quote_kind: "billete",
      default_rate_side: "sell",
      province_code: "AR-C",
      theme: "system",
      default_dashboard_view: "accrual",
    },
  });

  useEffect(() => {
    if (settingsQuery.data) {
      reset({
        name: settingsQuery.data.name,
        default_currency: settingsQuery.data.default_currency,
        default_quote_kind: settingsQuery.data.default_quote_kind,
        default_rate_side: settingsQuery.data.default_rate_side,
        province_code: settingsQuery.data.province_code,
        theme: settingsQuery.data.theme,
        default_dashboard_view: settingsQuery.data.default_dashboard_view,
      });
    }
  }, [settingsQuery.data, reset]);

  const updateMutation = useMutation({
    mutationFn: async (values: SettingsFormValues) => {
      const { data, error } = await apiClient.PATCH("/api/v1/settings", { body: values });
      if (error || !data) {
        throw new Error(extractApiErrorMessage(error, "No se pudieron guardar los cambios."));
      }
      return data;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(AUTH_QUERY_KEYS.settings, updated);
      void queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEYS.me });
      applyThemeWithWipe(updated.theme, themeFieldRef.current);
      toast.success("Ajustes guardados correctamente.");
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "No se pudieron guardar los cambios.");
    },
  });

  const onSubmit = async (values: SettingsFormValues) => {
    try {
      await updateMutation.mutateAsync(values);
    } catch {
      // Displayed via updateMutation.error
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Ajustes</h1>
        <p className="text-sm text-muted-foreground">
          Configurá tus preferencias, categorías y etiquetas.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-border pb-3" role="tablist">
        {(
          [
            { id: "preferences", label: "Preferencias" },
            { id: "categories", label: "Categorías" },
            { id: "tags", label: "Etiquetas" },
            { id: "charge-rules", label: "Reglas fiscales" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === tab.id
                ? "bg-secondary text-secondary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "categories" ? (
        <CategoriesTab />
      ) : activeTab === "tags" ? (
        <TagsTab />
      ) : activeTab === "charge-rules" ? (
        <ChargeRulesTab />
      ) : (
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Perfil y preferencias</CardTitle>
          <CardDescription>
            Estos valores se aplican por defecto en nuevos gastos y resúmenes.
          </CardDescription>
        </CardHeader>
        <form onSubmit={handleSubmit(onSubmit)} noValidate>
          <CardContent className="flex flex-col gap-5">
            {updateMutation.isError ? (
              <Alert variant="destructive">
                <AlertDescription className="flex items-center gap-2">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>{updateMutation.error.message}</span>
                </AlertDescription>
              </Alert>
            ) : null}

            <div className="flex flex-col gap-2">
              <Label htmlFor="settings-name">Nombre visible</Label>
              <Input
                id="settings-name"
                type="text"
                aria-invalid={Boolean(errors.name)}
                {...register("name")}
              />
              {errors.name ? (
                <p className="text-xs text-destructive">{errors.name.message}</p>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="settings-currency">Moneda por defecto</Label>
                <select
                  id="settings-currency"
                  className={SELECT_CLASS_NAME}
                  {...register("default_currency")}
                >
                  <option value="ARS">Pesos (ARS)</option>
                  <option value="USD">Dólares (USD)</option>
                </select>
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="settings-province">Provincia (referencia IIBB)</Label>
                <select
                  id="settings-province"
                  className={SELECT_CLASS_NAME}
                  {...register("province_code")}
                >
                  {(provincesQuery.data ?? []).map((province) => (
                    <option key={province.code} value={province.code}>
                      {province.name} ({province.default_iibb_percentage}%)
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="settings-quote-kind">Tipo de cotización BNA</Label>
                <select
                  id="settings-quote-kind"
                  className={SELECT_CLASS_NAME}
                  {...register("default_quote_kind")}
                >
                  <option value="billete">Billete</option>
                  <option value="divisa">Divisa</option>
                </select>
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="settings-rate-side">Punta BNA por defecto</Label>
                <select
                  id="settings-rate-side"
                  className={SELECT_CLASS_NAME}
                  {...register("default_rate_side")}
                >
                  <option value="sell">Venta</option>
                  <option value="buy">Compra</option>
                </select>
              </div>

              <div ref={themeFieldRef} className="flex flex-col gap-2">
                <Label htmlFor="settings-theme">Tema visual</Label>
                <select
                  id="settings-theme"
                  className={SELECT_CLASS_NAME}
                  {...register("theme")}
                >
                  <option value="system">Sistema</option>
                  <option value="dark">Oscuro</option>
                  <option value="light">Claro</option>
                </select>
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="settings-dashboard-view">Vista del dashboard</Label>
                <select
                  id="settings-dashboard-view"
                  className={SELECT_CLASS_NAME}
                  {...register("default_dashboard_view")}
                >
                  <option value="accrual">Devengado (fecha de compra/cuota)</option>
                  <option value="cash">Caja (mes de pago del resumen)</option>
                </select>
              </div>
            </div>
          </CardContent>
          <CardFooter>
            <Button type="submit" disabled={updateMutation.isPending || settingsQuery.isPending}>
              <Save data-icon="inline-start" />
              {updateMutation.isPending ? "Guardando..." : "Guardar cambios"}
            </Button>
          </CardFooter>
        </form>
      </Card>
      )}
    </div>
  );
}
