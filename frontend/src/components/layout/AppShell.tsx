import { Fragment, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  BarChart3,
  CalendarClock,
  CircleHelp,
  CreditCard,
  Download,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ReceiptText,
  Settings,
  Sun,
  Target,
  Wallet,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { NEW_EXPENSE_PATH, ROUTES } from "@/config/routes";
import {
  AUTH_QUERY_KEYS,
  useCurrentUser,
  useLogoutMutation,
  useUserSettings,
} from "@/features/auth/useAuth";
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

const SIDEBAR_STORAGE_KEY = "pagar-sidebar-collapsed";

interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
}

interface NavGroup {
  label: string;
  items: readonly NavItem[];
}

const NAV_GROUPS: readonly NavGroup[] = [
  {
    label: "Principal",
    items: [
      { to: ROUTES.dashboard, label: "Dashboard", icon: LayoutDashboard },
      { to: ROUTES.expenses, label: "Gastos", icon: ReceiptText },
      { to: ROUTES.incomes, label: "Ingresos", icon: Wallet },
      { to: ROUTES.budgets, label: "Presupuestos", icon: Target },
      { to: ROUTES.dueDates, label: "Vencimientos", shortLabel: "Agenda", icon: CalendarClock },
    ],
  },
  {
    label: "Finanzas",
    items: [
      { to: ROUTES.cards, label: "Tarjetas", icon: CreditCard },
      { to: ROUTES.exchangeRates, label: "Cambio", icon: ArrowLeftRight },
      { to: ROUTES.statistics, label: "Estadísticas", icon: BarChart3 },
    ],
  },
  {
    label: "Cuenta",
    items: [
      { to: ROUTES.settings, label: "Ajustes", icon: Settings },
      { to: ROUTES.help, label: "Ayuda", icon: CircleHelp },
    ],
  },
] as const;

const MOBILE_BOTTOM_ITEMS: readonly NavItem[] = [
  { to: ROUTES.dashboard, label: "Dashboard", shortLabel: "Inicio", icon: LayoutDashboard },
  { to: ROUTES.expenses, label: "Gastos", icon: ReceiptText },
  { to: ROUTES.dueDates, label: "Vencimientos", shortLabel: "Agenda", icon: CalendarClock },
  { to: ROUTES.cards, label: "Tarjetas", icon: CreditCard },
] as const;

function readInitialCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { data: user } = useCurrentUser();
  const dueAlertsQuery = useDueAlerts(Boolean(user));
  const dueAlertCount = dueAlertsQuery.data?.alert_count ?? 0;
  const dueOverdueCount = dueAlertsQuery.data?.overdue_count ?? 0;
  const logoutMutation = useLogoutMutation();
  const { canInstall, isOffline, promptInstall } = usePwaStatus();
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readInitialCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLDialogElement>(null);
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== "undefined" ? document.documentElement.classList.contains("dark") : true,
  );

  const settingsQuery = useUserSettings(Boolean(user));

  const themeMutation = useMutation({
    mutationFn: async (nextTheme: ThemePreference) => {
      const { data, error } = await apiClient.PATCH("/api/v1/settings", {
        body: { theme: nextTheme },
      });
      if (error) {
        throw new Error("No se pudo guardar el tema.");
      }
      return data;
    },
    onSuccess: (updated) => {
      if (updated) {
        queryClient.setQueryData(AUTH_QUERY_KEYS.settings, updated);
      }
    },
    onError: () => {
      const previousTheme: ThemePreference = settingsQuery.data?.theme ?? "system";
      applyThemeDom(previousTheme);
      setIsDark(resolveIsDark(previousTheme));
      toast.error("No se pudo guardar el tema.");
    },
  });

  useEffect(() => {
    if (settingsQuery.data?.theme) {
      applyThemeDom(settingsQuery.data.theme);
      setIsDark(resolveIsDark(settingsQuery.data.theme));
    }
  }, [settingsQuery.data?.theme]);

  useEffect(() => {
    if (
      settingsQuery.data?.theme !== "system" ||
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return undefined;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => {
      applyThemeDom("system");
      setIsDark(mq.matches);
    };
    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, [settingsQuery.data?.theme]);

  useEffect(() => {
    const dialog = drawerRef.current;
    if (!dialog) return;
    if (drawerOpen && !dialog.open) {
      dialog.showModal();
    } else if (!drawerOpen && dialog.open) {
      dialog.close();
    }
  }, [drawerOpen]);

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  const handleToggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleToggleTheme = (event: React.MouseEvent<HTMLButtonElement>) => {
    const nextTheme: ThemePreference = isDark ? "light" : "dark";
    applyThemeWithWipe(nextTheme, event.currentTarget);
    setIsDark(nextTheme === "dark");
    if (user) {
      themeMutation.mutate(nextTheme);
    }
  };

  const handleLogout = async () => {
    setDrawerOpen(false);
    try {
      await logoutMutation.mutateAsync();
    } catch {
      // Offline fallback: onSettled already cleared cached session data.
    } finally {
      navigate(ROUTES.login, { replace: true });
    }
  };

  const handleDrawerBackdropClick = (event: React.MouseEvent<HTMLDialogElement>) => {
    if (event.target === drawerRef.current) {
      setDrawerOpen(false);
    }
  };

  const renderAlertBadge = (compact = false) => {
    if (dueAlertCount <= 0) return null;
    return (
      <span
        className={cn(
          "inline-flex items-center justify-center rounded-full font-semibold leading-none",
          dueOverdueCount > 0
            ? "bg-destructive text-destructive-foreground"
            : "bg-warning text-warning-foreground",
          compact
            ? "absolute -right-1 -top-1 min-w-4 px-1 py-0.5 text-[10px]"
            : "ml-auto min-w-5 px-1.5 py-0.5 text-[11px]",
        )}
      >
        <span aria-hidden="true">{dueAlertCount > 99 ? "99+" : dueAlertCount}</span>
        <span className="sr-only">{`${dueAlertCount} en alerta`}</span>
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-background text-foreground lg:flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-lg"
      >
        Saltar al contenido
      </a>

      {/* Desktop collapsible sidebar */}
      <aside
        aria-label="Barra lateral"
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-card/85 backdrop-blur-md transition-[width] duration-200 ease-out motion-reduce:transition-none lg:flex",
          sidebarCollapsed ? "w-18" : "w-64",
        )}
      >
        <div
          className={cn(
            "flex h-16 shrink-0 items-center border-b border-border/70",
            sidebarCollapsed ? "justify-center px-2" : "justify-between px-4",
          )}
        >
          <Link
            to={ROUTES.dashboard}
            aria-label="pag.ar — Ir al dashboard"
            className="flex min-w-0 items-center gap-2.5 text-lg font-semibold tracking-tight"
          >
            <img
              src="/favicon.svg"
              alt=""
              width={28}
              height={28}
              className="size-7 shrink-0 rounded-lg"
            />
            {!sidebarCollapsed ? (
              <span className="truncate">
                pag<span className="text-muted-foreground">.ar</span>
              </span>
            ) : null}
          </Link>
          {!sidebarCollapsed ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleToggleSidebar}
              aria-expanded={!sidebarCollapsed}
              aria-label="Contraer barra lateral"
              title="Contraer barra lateral"
              className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
            >
              <PanelLeftClose className="size-4" />
            </Button>
          ) : null}
        </div>

        <nav
          aria-label="Principal"
          className="flex flex-1 flex-col gap-5 overflow-y-auto px-2.5 py-4"
        >
          {sidebarCollapsed ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleToggleSidebar}
              aria-expanded={!sidebarCollapsed}
              aria-label="Expandir barra lateral"
              title="Expandir barra lateral"
              className="mx-auto size-9 text-muted-foreground hover:text-foreground"
            >
              <PanelLeftOpen className="size-4" />
            </Button>
          ) : null}

          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="flex flex-col gap-1">
              {!sidebarCollapsed ? (
                <span className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {group.label}
                </span>
              ) : (
                <span className="sr-only">{group.label}</span>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const showAlert = item.to === ROUTES.dueDates && dueAlertCount > 0;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      cn(
                        "relative flex min-h-10 items-center rounded-lg text-sm font-medium transition-colors",
                        sidebarCollapsed ? "justify-center px-0" : "gap-2.5 px-3 py-2",
                        isActive
                          ? "bg-secondary text-secondary-foreground"
                          : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                      )
                    }
                  >
                    <Icon className="size-4 shrink-0" />
                    <span className={sidebarCollapsed ? "sr-only" : "truncate"}>{item.label}</span>
                    {showAlert ? renderAlertBadge(sidebarCollapsed) : null}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="flex shrink-0 flex-col gap-2 border-t border-border/70 p-3">
          {canInstall ? (
            <Button
              type="button"
              variant="outline"
              size={sidebarCollapsed ? "icon" : "sm"}
              aria-label="Instalar app"
              title="Instalar app"
              className={cn(!sidebarCollapsed && "w-full justify-start")}
              onClick={() => {
                void promptInstall();
              }}
            >
              <Download data-icon={sidebarCollapsed ? undefined : "inline-start"} />
              {!sidebarCollapsed ? "Instalar app" : null}
            </Button>
          ) : null}

          {!sidebarCollapsed && user ? (
            <p
              className="truncate px-2 text-xs text-muted-foreground"
              title={user.email}
            >
              {user.email}
            </p>
          ) : null}

          <div
            className={cn(
              "flex items-center gap-1.5",
              sidebarCollapsed ? "flex-col" : "flex-row",
            )}
          >
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={isDark ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
              title={isDark ? "Tema claro" : "Tema oscuro"}
              onClick={handleToggleTheme}
            >
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
            <Button
              type="button"
              variant="outline"
              size={sidebarCollapsed ? "icon" : "sm"}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              onClick={handleLogout}
              disabled={logoutMutation.isPending}
              className={cn(!sidebarCollapsed && "flex-1 justify-start")}
            >
              <LogOut data-icon={sidebarCollapsed ? undefined : "inline-start"} />
              {!sidebarCollapsed ? "Cerrar sesión" : null}
            </Button>
          </div>
        </div>
      </aside>

      {/* Main area + mobile chrome */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile sticky top bar */}
        <header className="sticky top-0 z-40 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur-md lg:hidden">
          <Link
            to={ROUTES.dashboard}
            className="flex min-w-0 items-center gap-2 text-base font-semibold tracking-tight"
          >
            <img
              src="/favicon.svg"
              alt=""
              width={26}
              height={26}
              className="size-6.5 shrink-0 rounded-md"
            />
            <span className="truncate">
              pag<span className="text-muted-foreground">.ar</span>
            </span>
          </Link>
          <div className="flex shrink-0 items-center gap-1.5">
            {canInstall ? (
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Instalar app"
                onClick={() => {
                  void promptInstall();
                }}
              >
                <Download className="size-4" />
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={isDark ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
              onClick={handleToggleTheme}
            >
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Abrir menú"
              aria-expanded={drawerOpen}
              aria-controls="mobile-nav-drawer"
              onClick={() => setDrawerOpen(true)}
            >
              <Menu className="size-4" />
            </Button>
          </div>
        </header>

        {isOffline ? (
          <div
            role="status"
            className="border-b border-warning/30 bg-warning/15 px-4 py-2 text-center text-xs font-medium text-warning sm:px-6"
          >
            <span className="inline-flex items-center gap-1.5">
              <WifiOff className="size-3.5 shrink-0" />
              Sin conexión a internet. Solo podés ver lo que ya estaba en pantalla; reconectate para
              cargar o guardar datos.
            </span>
          </div>
        ) : null}

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 focus:outline-none sm:px-6 lg:px-8 lg:py-8 lg:pb-10"
        >
          {children}
        </main>

        {/* Mobile bottom navigation bar */}
        <nav
          aria-label="Acceso rápido"
          className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-border bg-background/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
        >
          {MOBILE_BOTTOM_ITEMS.map((item, index) => {
            const Icon = item.icon;
            const showAlert = item.to === ROUTES.dueDates && dueAlertCount > 0;
            return (
              <Fragment key={item.to}>
                {index === MOBILE_BOTTOM_ITEMS.length / 2 ? (
                  <Link
                    to={NEW_EXPENSE_PATH}
                    replace={location.pathname === ROUTES.expenses}
                    aria-label="Nuevo gasto"
                    className="flex min-h-14 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium text-foreground"
                  >
                    <span className="inline-flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Plus className="size-4" />
                    </span>
                    <span>Nuevo</span>
                  </Link>
                ) : null}
                <NavLink
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      "relative flex min-h-14 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors",
                      isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                    )
                  }
                >
                  <span className="relative inline-flex">
                    <Icon className="size-5" />
                    {showAlert ? renderAlertBadge(true) : null}
                  </span>
                  <span className="truncate">{item.shortLabel ?? item.label}</span>
                </NavLink>
              </Fragment>
            );
          })}
          <button
            type="button"
            aria-label="Más secciones"
            aria-expanded={drawerOpen}
            aria-controls="mobile-nav-drawer"
            onClick={() => setDrawerOpen(true)}
            className="flex min-h-14 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <Menu className="size-5" />
            <span>Más</span>
          </button>
        </nav>

        {/* Native accessible <dialog> drawer for mobile */}
        <dialog
          id="mobile-nav-drawer"
          ref={drawerRef}
          aria-label="Menú completo"
          className="mobile-nav-drawer lg:hidden"
          onClose={() => setDrawerOpen(false)}
          onClick={handleDrawerBackdropClick}
        >
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
            <span className="flex items-center gap-2 text-base font-semibold tracking-tight">
              <img src="/favicon.svg" alt="" width={24} height={24} className="size-6 rounded-md" />
              <span>
                pag<span className="text-muted-foreground">.ar</span>
              </span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Cerrar menú"
              onClick={() => setDrawerOpen(false)}
            >
              <X className="size-4" />
            </Button>
          </div>

          <nav aria-label="Secciones de la app" className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
            {NAV_GROUPS.map((group) => (
              <div key={group.label} className="flex flex-col gap-1">
                <span className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {group.label}
                </span>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const showAlert = item.to === ROUTES.dueDates && dueAlertCount > 0;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setDrawerOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                          isActive
                            ? "bg-secondary text-secondary-foreground"
                            : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                        )
                      }
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                      {showAlert ? renderAlertBadge(false) : null}
                    </NavLink>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="flex shrink-0 flex-col gap-2.5 border-t border-border p-4">
            {user ? (
              <p className="truncate text-xs text-muted-foreground" title={user.email}>
                {user.email}
              </p>
            ) : null}
            {canInstall ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full justify-start"
                onClick={() => {
                  setDrawerOpen(false);
                  void promptInstall();
                }}
              >
                <Download data-icon="inline-start" />
                Instalar app
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full justify-start"
              onClick={handleLogout}
              disabled={logoutMutation.isPending}
            >
              <LogOut data-icon="inline-start" />
              Cerrar sesión
            </Button>
          </div>
        </dialog>
      </div>
    </div>
  );
}
