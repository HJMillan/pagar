import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { AppProviders } from "@/app/providers";
import { AppRouter } from "@/app/router";
import { AppErrorBoundary } from "@/components/layout/AppErrorBoundary";
import { initFrontendSentry } from "@/config/observability";
import { registerServiceWorker } from "@/utils/pwa";
import "@/styles/globals.css";

initFrontendSentry();
registerServiceWorker();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppErrorBoundary>
      <AppProviders>
        <AppRouter />
      </AppProviders>
    </AppErrorBoundary>
  </StrictMode>,
);
