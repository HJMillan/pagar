import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "@/components/layout/AppShell";
import { server } from "@/test/server";

function renderAppShell() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AppShell>
          <h1>Contenido de prueba</h1>
        </AppShell>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeAll(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
  }
});

beforeEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();

  server.use(
    http.get("*/api/v1/auth/me", () =>
      HttpResponse.json({
        id: "00000000-0000-0000-0000-000000000001",
        name: "Jesús",
        email: "jesus@pag.ar",
        role: "admin",
        created_at: "2026-12-29T00:00:00Z",
      }),
    ),
    http.get("*/api/v1/settings", () =>
      HttpResponse.json({
        theme: "dark",
        default_currency: "ARS",
        default_rate_type: "bna_billete_venta",
        province_code: "AR-C",
      }),
    ),
    http.get("*/api/v1/due-dates/alerts", () =>
      HttpResponse.json({
        alert_count: 3,
        overdue_count: 1,
        upcoming_count: 2,
      }),
    ),
  );
});

describe("AppShell", () => {
  it("renders skip link, grouped desktop links and persists sidebar collapse state", async () => {
    const user = userEvent.setup();
    renderAppShell();

    expect(screen.getByRole("link", { name: /saltar al contenido/i })).toHaveAttribute(
      "href",
      "#main-content",
    );
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");

    const collapseBtn = screen.getByRole("button", { name: "Contraer barra lateral" });
    expect(collapseBtn).toHaveAttribute("aria-expanded", "true");

    await user.click(collapseBtn);

    expect(window.localStorage.getItem("pagar-sidebar-collapsed")).toBe("true");
    expect(screen.getByRole("button", { name: "Expandir barra lateral" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("offers to add an expense from any screen", () => {
    renderAppShell();
    expect(screen.getByRole("link", { name: "Nuevo gasto" })).toHaveAttribute(
      "href",
      "/expenses?new=1",
    );
  });

  it("does not promise saved data when there is no connection", () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    renderAppShell();
    expect(
      screen.getByText(
        "Sin conexión a internet. Solo podés ver lo que ya estaba en pantalla; reconectate para cargar o guardar datos.",
      ),
    ).toBeInTheDocument();
  });

  it("shows and announces the due date alerts", async () => {
    renderAppShell();

    // The count is part of the link's name, so a screen reader reads it too
    const links = await screen.findAllByRole("link", { name: /^Vencimientos\s*3 en alerta$/ });
    expect(links[0]).toHaveTextContent("3");
  });

  it("opens and closes native mobile dialog navigation drawer", async () => {
    const user = userEvent.setup();
    renderAppShell();

    const openBtn = screen.getByRole("button", { name: "Abrir menú" });
    await user.click(openBtn);

    const dialog = document.getElementById("mobile-nav-drawer") as HTMLDialogElement;
    expect(dialog).toBeTruthy();
    expect(dialog.hasAttribute("open")).toBe(true);

    const closeBtn = screen.getByRole("button", { name: "Cerrar menú" });
    await user.click(closeBtn);

    await waitFor(() => {
      expect(dialog.hasAttribute("open")).toBe(false);
    });
  });
});
