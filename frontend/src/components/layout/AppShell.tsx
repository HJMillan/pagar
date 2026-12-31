import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  BarChart3,
  CalendarClock,
  CreditCard,
  Download,
  LayoutDashboard,
  LogOut,
  Moon,
  ReceiptText,
  Settings,
  Sun,
  Target,
  Wallet,
  WifiOff,
} from "lucide-react";
import { Link, NavLink, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { ROUTES } from "@/config/routes";
import { AUTH_QUERY_KEYS, useCurrentUser, useLogoutMutation } from "@/features/auth/useAuth";
import { useDueAlerts } from "@/features/due-dates/useDueDates";
import { cn } from "@/lib/utils";
import { apiClient } from "@/services/api/client";
import { usePwaStatus } from "@/utils/pwa";
import {
  applyThemeDom,
  applyThemeWithWipe,
  resolveIsDark,
  type ThemePreference,
} from "@/utils/theme";

const NAV_ITEMS = [
  { to: ROUTES.dashboard, label: "Dashboard", icon: LayoutDashboard },
  { to: ROUTES.expenses, label: "Gastos", icon: ReceiptText },
  { to: ROUTES.incomes, label: "Ingresos", icon: Wallet },
  { to: ROUTES.budgets, label: "Presupuestos", icon: Target },
  { to: ROUTES.dueDates, label: "Vencimientos", icon: CalendarClock },
  { to: ROUTES.cards, label: "Tarjetas", icon: CreditCard },
  { to: ROUTES.exchangeRates, label: "Cambio", icon: ArrowLeftRight },
  { to: ROUTES.statistics, label: "Estadísticas", icon: BarChart3 },
  { to: ROUTES.settings, label: "Ajustes", icon: Settings },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: user } = useCurrentUser();
  const dueAlertsQuery = useDueAlerts(Boolean(user));
  const dueAlertCount = dueAlertsQuery.data?.alert_count ?? 0;
  const dueOverdueCount = dueAlertsQuery.data?.overdue_count ?? 0;
  const logoutMutation = useLogoutMutation();
  const { canInstall, isOffline, promptInstall } = usePwaStatus();
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== "undefined" ? document.documentElement.classList.contains("dark") : true,
  );

  const settingsQuery = useQuery({
    queryKey: AUTH_QUERY_KEYS.settings,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/settings");
      if (error || !data) {
        throw new Error("No se pudieron cargar los ajustes.");
      }
      return data;
    },
    enabled: Boolean(user),
  });

  const themeMutation = useMutation({
    mutationFn: async (nextTheme: ThemePreference) => {
      const { data } = await apiClient.PATCH("/api/v1/settings", {
        body: { theme: nextTheme },
      });
      return data;
    },
    onSuccess: (updated) => {
      if (updated) {
        queryClient.setQueryData(AUTH_QUERY_KEYS.settings, updated);
      }
    },
  });

  useEffect(() => {
    if (settingsQuery.data?.theme) {
      applyThemeDom(settingsQuery.data.theme);
      setIsDark(resolveIsDark(settingsQuery.data.theme));
    }
  }, [settingsQuery.data?.theme]);

  const handleToggleTheme = (event: React.MouseEvent<HTMLButtonElement>) => {
    const nextTheme: ThemePreference = isDark ? "light" : "dark";
    applyThemeWithWipe(nextTheme, event.currentTarget);
    setIsDark(nextTheme === "dark");
    if (user) {
      themeMutation.mutate(nextTheme);
    }
  };

  const handleLogout = async () => {
    await logoutMutation.mutateAsync();
    navigate(ROUTES.login, { replace: true });
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border bg-surface-glass/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
          <div className="flex min-w-0 items-center gap-4">
            <Link to={ROUTES.dashboard} className="shrink-0 text-lg font-semibold tracking-tight">
              pag<span className="text-muted-foreground">.ar</span>
            </Link>
            <nav
              className="flex items-center gap-1 overflow-x-auto"
              aria-label="Navegación principal"
            >
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      cn(
                        "inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                        isActive
                          ? "bg-secondary text-secondary-foreground"
                          : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                      )
                    }
                  >
                    <Icon className="size-4" />
                    {item.label}
                    {item.to === ROUTES.dueDates && dueAlertCount > 0 ? (
                      <span
                        aria-label={`${dueAlertCount} vencimientos en alerta`}
                        className={cn(
                          "ml-0.5 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none",
                          dueOverdueCount > 0
                            ? "bg-destructive text-destructive-foreground"
                            : "bg-warning text-warning-foreground",
                        )}
                      >
                        {dueAlertCount}
                      </span>
                    ) : null}
                  </NavLink>
                );
              })}
            </nav>
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            {canInstall ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  void promptInstall();
                }}
              >
                <Download data-icon="inline-start" />
                Instalar app
              </Button>
            ) : null}
            {user ? (
              <span className="hidden text-sm text-muted-foreground sm:inline">{user.email}</span>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={isDark ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
              title={isDark ? "Tema claro" : "Tema oscuro"}
              onClick={handleToggleTheme}
            >
              {isDark ? <Sun /> : <Moon />}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleLogout}
              disabled={logoutMutation.isPending}
            >
              <LogOut data-icon="inline-start" />
              Cerrar sesión
            </Button>
          </div>
        </div>
      </header>
      {isOffline ? (
        <div
          role="status"
          className="border-b border-warning/30 bg-warning/15 px-6 py-2 text-center text-xs font-medium text-warning"
        >
          <span className="inline-flex items-center gap-1.5">
            <WifiOff className="size-3.5" />
            Sin conexión a internet. Mostrando datos disponibles; reconectate para guardar cambios.
          </span>
        </div>
      ) : null}
      <main className="mx-auto max-w-6xl px-6 py-10">{children}</main>
    </div>
  );
}
