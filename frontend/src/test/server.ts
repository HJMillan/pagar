import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";

export const server = setupServer(
  http.get("*/api/v1/auth/config", () =>
    HttpResponse.json({ public_registration_enabled: false, email_enabled: false }),
  ),
  http.get("*/api/v1/due-dates/alerts", () =>
    HttpResponse.json({
      alert_count: 0,
      overdue_count: 0,
      due_today_count: 0,
      due_soon_count: 0,
      items: [],
    }),
  ),
  http.get("*/api/v1/settings", () =>
    HttpResponse.json({
      user_id: "00000000-0000-0000-0000-000000000001",
      default_currency: "ARS",
      default_quote_kind: "billete",
      default_rate_side: "sell",
      province_code: "AR-C",
      theme: "system",
      default_dashboard_view: "accrual",
      updated_at: "2026-12-31T00:00:00Z",
    }),
  ),
);
