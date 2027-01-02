import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { HelpPage } from "@/features/help/HelpPage";
import { HELP_SECTIONS } from "@/features/help/helpContent";
import { server } from "@/test/server";

function renderPage(path = "/help") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <HelpPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const getTopic = (title: string) =>
  screen.getByRole("heading", { level: 3, name: title }).closest("details");

describe("HelpPage", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    server.use(
      http.get("*/api/v1/auth/me", () =>
        HttpResponse.json(
          { error: { code: "AUTH_INVALID_TOKEN", message: "", details: {}, request_id: "req_1" } },
          { status: 401 },
        ),
      ),
      http.post("*/api/v1/auth/refresh", () =>
        HttpResponse.json(
          { error: { code: "AUTH_INVALID_TOKEN", message: "", details: {}, request_id: "req_2" } },
          { status: 401 },
        ),
      ),
    );
  });

  it("opens without a session and lists every section", async () => {
    renderPage();
    for (const { title } of HELP_SECTIONS) {
      expect(screen.getByRole("heading", { level: 2, name: title })).toBeInTheDocument();
    }
    expect(await screen.findByRole("link", { name: "Iniciar sesión" })).toBeInTheDocument();
  });

  it("finds a topic without accents and by the other names people use", async () => {
    const user = userEvent.setup();
    renderPage();
    const search = screen.getByRole("searchbox", { name: "Buscar en la ayuda" });

    await user.type(search, "COTIZACION resumen confirmar");
    expect(getTopic("Confirmar la cotización del resumen")).toBeInTheDocument();
    expect(screen.queryByText("Plantillas para gastos frecuentes")).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "password");
    expect(getTopic("Cambiar la contraseña")).toHaveAttribute("open");
    expect(screen.getByRole("status")).toHaveTextContent("2 resultados");
  });

  it("says what to do when nothing matches and recovers from the index", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByRole("searchbox"), "xyz");
    expect(screen.getByRole("status")).toHaveTextContent("No hay nada sobre «xyz»");

    await user.click(screen.getByRole("link", { name: "Cuotas" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getByRole("heading", { level: 2, name: "Cuotas" })).toHaveFocus();
  });

  it("opens the topic of the link", () => {
    renderPage("/help#en-que-resumen");
    expect(getTopic("¿En qué resumen cae una compra?")).toHaveAttribute("open");
    expect(getTopic("¿Por qué cambió el total de un gasto en dólares?")).not.toHaveAttribute("open");
  });

  it("has a unique link for each section and topic, and no unclosed bold text", () => {
    const ids = HELP_SECTIONS.flatMap(({ id, topics }) => [id, ...topics.map((topic) => topic.id)]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(JSON.stringify(HELP_SECTIONS).split("**").length % 2).toBe(1);
    const { container } = renderPage();
    expect(container.textContent).not.toContain("**");
  });
});
