import type { ReactNode } from "react";
import * as Sentry from "@sentry/react";

import { Button } from "@/components/ui/button";
import { ROUTES } from "@/config/routes";

function ErrorFallback() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
      <section className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
          pag.ar
        </p>
        <h1 className="mt-2 text-xl font-semibold">Algo salió mal</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Ocurrió un error inesperado al mostrar esta pantalla.
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <Button type="button" onClick={() => window.location.reload()}>
            Recargar página
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              window.location.assign(ROUTES.home);
            }}
          >
            Ir al inicio
          </Button>
        </div>
      </section>
    </main>
  );
}

export function AppErrorBoundary({ children }: { children: ReactNode }) {
  return (
    <Sentry.ErrorBoundary fallback={<ErrorFallback />}>
      {children}
    </Sentry.ErrorBoundary>
  );
}
