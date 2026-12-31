import { type ComponentType, lazy } from "react";

const RELOAD_GUARD_KEY = "pagar-chunk-reload";

type PageLoader = () => Promise<{ default: ComponentType }>;

/**
 * After a deploy, an open tab still asks for the previous build's files. Reload once to
 * pick up the new build; if it fails again, let the error boundary explain it.
 */
export async function loadPage(
  load: PageLoader,
  reload: () => void = () => window.location.reload(),
): Promise<{ default: ComponentType }> {
  try {
    const page = await load();
    window.sessionStorage.removeItem(RELOAD_GUARD_KEY);
    return page;
  } catch (error) {
    if (!navigator.onLine || window.sessionStorage.getItem(RELOAD_GUARD_KEY)) {
      window.sessionStorage.removeItem(RELOAD_GUARD_KEY);
      throw error;
    }
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, "1");
    reload();
    return new Promise(() => {});
  }
}

const loadDashboard: PageLoader = () =>
  import("@/features/dashboard/DashboardPage").then((m) => ({ default: m.DashboardPage }));
const loadExpenses: PageLoader = () =>
  import("@/features/expenses/ExpensesPage").then((m) => ({ default: m.ExpensesPage }));
const loadCards: PageLoader = () =>
  import("@/features/cards/CardsPage").then((m) => ({ default: m.CardsPage }));
const loadBudgets: PageLoader = () =>
  import("@/features/budgets/BudgetsPage").then((m) => ({ default: m.BudgetsPage }));
const loadIncomes: PageLoader = () =>
  import("@/features/incomes/IncomesPage").then((m) => ({ default: m.IncomesPage }));
const loadDueDates: PageLoader = () =>
  import("@/features/due-dates/DueDatesPage").then((m) => ({ default: m.DueDatesPage }));
const loadExchangeRates: PageLoader = () =>
  import("@/features/exchange-rates/ExchangeRatesPage").then((m) => ({
    default: m.ExchangeRatesPage,
  }));
const loadStatistics: PageLoader = () =>
  import("@/features/statistics/StatisticsPage").then((m) => ({ default: m.StatisticsPage }));
const loadSettings: PageLoader = () =>
  import("@/features/settings/SettingsPage").then((m) => ({ default: m.SettingsPage }));

export const HomePage = lazy(() =>
  loadPage(() => import("@/features/home/HomePage").then((m) => ({ default: m.HomePage }))),
);
export const LoginPage = lazy(() =>
  loadPage(() => import("@/features/auth/LoginPage").then((m) => ({ default: m.LoginPage }))),
);
export const RegisterPage = lazy(() =>
  loadPage(() => import("@/features/auth/RegisterPage").then((m) => ({ default: m.RegisterPage }))),
);
export const DashboardPage = lazy(() => loadPage(loadDashboard));
export const ExpensesPage = lazy(() => loadPage(loadExpenses));
export const CardsPage = lazy(() => loadPage(loadCards));
export const BudgetsPage = lazy(() => loadPage(loadBudgets));
export const IncomesPage = lazy(() => loadPage(loadIncomes));
export const DueDatesPage = lazy(() => loadPage(loadDueDates));
export const ExchangeRatesPage = lazy(() => loadPage(loadExchangeRates));
export const StatisticsPage = lazy(() => loadPage(loadStatistics));
export const SettingsPage = lazy(() => loadPage(loadSettings));

const PRIVATE_PAGE_LOADERS = [
  loadDashboard,
  loadExpenses,
  loadCards,
  loadBudgets,
  loadIncomes,
  loadDueDates,
  loadExchangeRates,
  loadStatistics,
  loadSettings,
];

/**
 * Downloads the remaining private pages while the browser is idle, so moving between
 * them is instant and the service worker keeps them available offline.
 */
export function prefetchPrivatePages(): () => void {
  if (typeof window.requestIdleCallback !== "function") return () => {};
  const handle = window.requestIdleCallback(() => {
    for (const load of PRIVATE_PAGE_LOADERS) {
      load().catch(() => {
        // Best effort: the page is requested again when the user opens it.
      });
    }
  });
  return () => window.cancelIdleCallback(handle);
}
