import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";

export const server = setupServer(
  http.get("*/api/v1/due-dates/alerts", () =>
    HttpResponse.json({
      alert_count: 0,
      overdue_count: 0,
      due_today_count: 0,
      due_soon_count: 0,
      items: [],
    }),
  ),
);
