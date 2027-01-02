import { type ComponentType, lazy } from "react";

const RELOAD_GUARD_KEY = "pagar-chunk-reload";

/** Returns null when the browser blocks storage, so callers can tell it apart from "not set". */
function getReloadGuardStorage(): Storage | null {
  try {
    const storage = window.sessionStorage;
    storage.getItem(RELOAD_GUARD_KEY);
    return storage;
  } catch {
    return null;
  }
}

type PageLoader = () => Promise<{ default: ComponentType }>;

/**
 * After a deploy, an open tab still asks for the previous build's files. Reload once to
 * pick up the new build; if it fails again, let the error boundary explain it.
 */
export async function loadPage(
  load: PageLoader,
  reload: () => void = () => window.location.reload(),
): Promise<{ default: ComponentType }> {
  const storage = getReloadGuardStorage();
  try {
    const page = await load();
    storage?.removeItem(RELOAD_GUARD_KEY);
    return page;
  } catch (error) {
    // Without storage there is no way to remember the reload, so it could loop forever.
    if (!storage || !navigator.onLine || storage.getItem(RELOAD_GUARD_KEY)) {
      storage?.removeItem(RELOAD_GUARD_KEY);
      throw error;
    }
    try {
      storage.setItem(RELOAD_GUARD_KEY, "1");
    } catch {
      throw error;
    }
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
export const ForgotPasswordPage = lazy(() =>
  loadPage(() =>
    import("@/features/auth/ForgotPasswordPage").then((m) => ({ default: m.ForgotPasswordPage })),
  ),
);
export const ResetPasswordPage = lazy(() =>
  loadPage(() =>
    import("@/features/auth/ResetPasswordPage").then((m) => ({ default: m.ResetPasswordPage })),
  ),
);
export const VerifyEmailPage = lazy(() =>
  loadPage(() =>
    import("@/features/auth/VerifyEmailPage").then((m) => ({ default: m.VerifyEmailPage })),
  ),
);
export const HelpPage = lazy(() =>
  loadPage(() => import("@/features/help/HelpPage").then((m) => ({ default: m.HelpPage }))),
);
export const PrivacyPage = lazy(() =>
  loadPage(() => import("@/features/legal/PrivacyPage").then((m) => ({ default: m.PrivacyPage }))),
);
export const TermsPage = lazy(() =>
  loadPage(() => import("@/features/legal/TermsPage").then((m) => ({ default: m.TermsPage }))),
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

/** Safari has no `requestIdleCallback`; wait a moment so the current page loads first. */
const PREFETCH_FALLBACK_DELAY_MS = 2000;

/**
 * Downloads the remaining private pages while the browser is idle, so moving between
 * them is instant and the service worker keeps them available offline.
 */
export function prefetchPrivatePages(): () => void {
  const prefetch = () => {
    for (const load of PRIVATE_PAGE_LOADERS) {
      load().catch(() => {
        // Best effort: the page is requested again when the user opens it.
      });
    }
  };
  if (typeof window.requestIdleCallback !== "function") {
    const timer = window.setTimeout(prefetch, PREFETCH_FALLBACK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }
  const handle = window.requestIdleCallback(prefetch);
  return () => window.cancelIdleCallback(handle);
}
