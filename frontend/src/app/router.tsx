import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import { ProtectedRoute } from "@/components/layout/ProtectedRoute";
import { KpiGridSkeleton, PageSectionSkeleton } from "@/components/ui/skeleton";
import { ROUTES } from "@/config/routes";
import { RouteMetaSync } from "@/utils/usePageMeta";
import { LoginPage } from "@/features/auth/LoginPage";
import { RegisterPage } from "@/features/auth/RegisterPage";
import { BudgetsPage } from "@/features/budgets/BudgetsPage";
import { CardsPage } from "@/features/cards/CardsPage";
import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { DueDatesPage } from "@/features/due-dates/DueDatesPage";
import { ExchangeRatesPage } from "@/features/exchange-rates/ExchangeRatesPage";
import { ExpensesPage } from "@/features/expenses/ExpensesPage";
import { IncomesPage } from "@/features/incomes/IncomesPage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { StatisticsPage } from "@/features/statistics/StatisticsPage";

const HomePage = lazy(() =>
  import("@/features/home/HomePage").then((mod) => ({ default: mod.HomePage })),
);

function RouteFallback() {
  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col gap-6 bg-background px-6 py-12 text-foreground">
      <KpiGridSkeleton count={3} label="Cargando página..." />
      <PageSectionSkeleton rows={4} label="Cargando sección..." />
    </div>
  );
}

export function AppRouter() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <RouteMetaSync />
      <Routes>
        <Route path={ROUTES.home} element={<HomePage />} />
        <Route path={ROUTES.login} element={<LoginPage />} />
        <Route path={ROUTES.register} element={<RegisterPage />} />
        <Route
          path={ROUTES.dashboard}
          element={
            <ProtectedRoute>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={ROUTES.expenses}
          element={
            <ProtectedRoute>
              <ExpensesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={ROUTES.cards}
          element={
            <ProtectedRoute>
              <CardsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={ROUTES.budgets}
          element={
            <ProtectedRoute>
              <BudgetsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={ROUTES.incomes}
          element={
            <ProtectedRoute>
              <IncomesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={ROUTES.dueDates}
          element={
            <ProtectedRoute>
              <DueDatesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={ROUTES.exchangeRates}
          element={
            <ProtectedRoute>
              <ExchangeRatesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={ROUTES.statistics}
          element={
            <ProtectedRoute>
              <StatisticsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={ROUTES.settings}
          element={
            <ProtectedRoute>
              <SettingsPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to={ROUTES.home} replace />} />
      </Routes>
    </Suspense>
  );
}
