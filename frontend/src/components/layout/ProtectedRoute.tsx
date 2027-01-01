import { Suspense, useEffect } from "react";
import { Navigate } from "react-router-dom";

import { prefetchPrivatePages } from "@/app/pages";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { PageSectionSkeleton } from "@/components/ui/skeleton";
import { ROUTES } from "@/config/routes";
import { useCurrentUser, useUserSettings } from "@/features/auth/useAuth";

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { data: user, isPending, isError, isFetching, refetch } = useCurrentUser();
  const isAuthenticated = Boolean(user);
  // Asked together with the session: several screens need the settings before their own data.
  useUserSettings();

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

  if (!user && isError) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4 text-center">
        <p role="alert" className="text-sm text-muted-foreground">
          No pudimos verificar tu sesión. Revisá tu conexión e intentá de nuevo.
        </p>
        <Button type="button" disabled={isFetching} onClick={() => void refetch()}>
          Reintentar
        </Button>
      </main>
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
