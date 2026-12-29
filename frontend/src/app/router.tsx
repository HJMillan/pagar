import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import { ROUTES } from "@/config/routes";
import { LoginPlaceholderPage } from "@/features/auth/LoginPlaceholderPage";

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
        <Route path={ROUTES.login} element={<LoginPlaceholderPage mode="login" />} />
        <Route path={ROUTES.register} element={<LoginPlaceholderPage mode="register" />} />
        <Route path="*" element={<Navigate to={ROUTES.home} replace />} />
      </Routes>
    </Suspense>
  );
}
