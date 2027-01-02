import { Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import {
  BudgetsPage,
  CardsPage,
  DashboardPage,
  DueDatesPage,
  ExchangeRatesPage,
  ExpensesPage,
  ForgotPasswordPage,
  HelpPage,
  HomePage,
  IncomesPage,
  LoginPage,
  PrivacyPage,
  RegisterPage,
  ResetPasswordPage,
  SettingsPage,
  StatisticsPage,
  TermsPage,
  VerifyEmailPage,
} from "@/app/pages";
import { ProtectedRoute } from "@/components/layout/ProtectedRoute";
import { KpiGridSkeleton, PageSectionSkeleton } from "@/components/ui/skeleton";
import { ROUTES } from "@/config/routes";
import { RouteMetaSync } from "@/utils/usePageMeta";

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
        <Route path={ROUTES.forgotPassword} element={<ForgotPasswordPage />} />
        <Route path={ROUTES.resetPassword} element={<ResetPasswordPage />} />
        <Route path={ROUTES.verifyEmail} element={<VerifyEmailPage />} />
        <Route path={ROUTES.help} element={<HelpPage />} />
        <Route path={ROUTES.terms} element={<TermsPage />} />
        <Route path={ROUTES.privacy} element={<PrivacyPage />} />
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
