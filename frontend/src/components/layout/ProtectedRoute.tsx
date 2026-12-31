import { Suspense, useEffect } from "react";
import { Navigate } from "react-router-dom";

import { prefetchPrivatePages } from "@/app/pages";
import { AppShell } from "@/components/layout/AppShell";
import { PageSectionSkeleton } from "@/components/ui/skeleton";
import { ROUTES } from "@/config/routes";
import { useCurrentUser } from "@/features/auth/useAuth";

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { data: user, isPending } = useCurrentUser();
  const isAuthenticated = Boolean(user);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    return prefetchPrivatePages();
  }, [isAuthenticated]);

  if (isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Verificando sesión...
      </div>
    );
  }

  if (!user) {
    return <Navigate to={ROUTES.login} replace />;
  }

  return (
    <AppShell>
      <Suspense fallback={<PageSectionSkeleton rows={6} label="Cargando sección..." />}>
        {children}
      </Suspense>
    </AppShell>
  );
}
