import { useState } from "react";

import { useUserSettings } from "@/features/auth/useAuth";
import type { ViewMode } from "@/features/dashboard/useAnalytics";

/** The view picked on this screen or, until then, the default one from settings. */
export function useViewMode() {
  const [pickedView, setPickedView] = useState<ViewMode | null>(null);
  const settingsQuery = useUserSettings();
  const defaultView = settingsQuery.data?.default_dashboard_view;

  return {
    viewMode: pickedView ?? defaultView ?? "accrual",
    setViewMode: setPickedView,
    /** False while the default view is unknown: asking for data now could ask for the wrong one. */
    isViewModeReady: pickedView !== null || defaultView !== undefined || !settingsQuery.isFetching,
  };
}
