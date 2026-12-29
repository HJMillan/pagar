import { Navigate } from "react-router-dom";

import { AppShell } from "@/components/layout/AppShell";
import { ROUTES } from "@/config/routes";
import { useCurrentUser } from "@/features/auth/useAuth";

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { data: user, isPending } = useCurrentUser();

  if (isPending) {
    return (
      <div className="dark flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Verificando sesión...
      </div>
    );
  }

  if (!user) {
    return <Navigate to={ROUTES.login} replace />;
  }

  return <AppShell>{children}</AppShell>;
}
