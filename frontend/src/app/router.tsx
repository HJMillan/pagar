import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import { ProtectedRoute } from "@/components/layout/ProtectedRoute";
import { ROUTES } from "@/config/routes";
import { LoginPage } from "@/features/auth/LoginPage";
import { RegisterPage } from "@/features/auth/RegisterPage";
import { CardsPage } from "@/features/cards/CardsPage";
import { DashboardPlaceholderPage } from "@/features/dashboard/DashboardPlaceholderPage";
import { ExchangeRatesPage } from "@/features/exchange-rates/ExchangeRatesPage";
import { ExpensesPage } from "@/features/expenses/ExpensesPage";
import { SettingsPage } from "@/features/settings/SettingsPage";

const HomePage = lazy(() =>
  import("@/features/home/HomePage").then((mod) => ({ default: mod.HomePage })),
);

function RouteFallback() {
  return (
    <div className="dark flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
      Cargando...
    </div>
  );
}

export function AppRouter() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path={ROUTES.home} element={<HomePage />} />
        <Route path={ROUTES.login} element={<LoginPage />} />
        <Route path={ROUTES.register} element={<RegisterPage />} />
        <Route
          path={ROUTES.dashboard}
          element={
            <ProtectedRoute>
              <DashboardPlaceholderPage />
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
          path={ROUTES.exchangeRates}
          element={
            <ProtectedRoute>
              <ExchangeRatesPage />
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
