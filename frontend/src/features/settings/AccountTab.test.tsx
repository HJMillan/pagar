import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Toaster } from "@/components/ui/toast";
import { AccountTab } from "@/features/settings/AccountTab";
import { describeDevice } from "@/features/settings/describeDevice";
import { server } from "@/test/server";

const WINDOWS_CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

let sessions: { id: string; user_agent: string; last_active_at: string; is_current: boolean }[];

function renderTab() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/settings"]}>
        <Routes>
          <Route path="/settings" element={<AccountTab />} />
          <Route path="/" element={<div>Home</div>} />
        </Routes>
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  sessions = [
    {
      id: "a",
      user_agent: WINDOWS_CHROME,
      last_active_at: "2027-01-02T15:30:00Z",
      is_current: true,
    },
    {
      id: "b",
      user_agent: IPHONE_SAFARI,
      last_active_at: "2027-01-02T02:05:00Z",
      is_current: false,
    },
  ];
  server.use(http.get("*/api/v1/auth/sessions", () => HttpResponse.json(sessions)));
});

describe("AccountTab", () => {
  it("changes the password and explains a wrong one", async () => {
    const bodies: unknown[] = [];
    server.use(
      http.put("*/api/v1/auth/password", async ({ request }) => {
        bodies.push(await request.json());
        return bodies.length === 1
          ? HttpResponse.json(
              { error: { message: "La contraseña actual no es correcta." } },
              { status: 422 },
            )
          : HttpResponse.json({ message: "Contraseña cambiada. Cerramos tus otras sesiones." });
      }),
    );
    renderTab();
    await userEvent.type(screen.getByLabelText("Contraseña actual"), "vieja");
    await userEvent.type(screen.getByLabelText(/^Contraseña nueva/), "Otra-clave-456");
    await userEvent.type(screen.getByLabelText(/^Repetí/), "Otra-clave-456");
    await userEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
    expect(await screen.findByText("La contraseña actual no es correcta.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
    expect(await screen.findByText(/^Contraseña cambiada/)).toBeInTheDocument();
    expect(screen.getByLabelText("Contraseña actual")).toHaveValue("");
    expect(bodies[1]).toEqual({ current_password: "vieja", new_password: "Otra-clave-456" });
  });

  it("lists the sessions in Argentine time and closes one", async () => {
    server.use(
      http.delete("*/api/v1/auth/sessions/:id", ({ params }) => {
        sessions = sessions.filter((session) => session.id !== params.id);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderTab();
    expect(await screen.findByText("Chrome en Windows")).toBeInTheDocument();
    expect(screen.getByText("Esta sesión")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Cerrar sesión de Safari en iPhone, 01/01/2027, 23:05" }),
    );
    expect(await screen.findByText("Sesión cerrada.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Safari en iPhone")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Cerrar las demás" })).not.toBeInTheDocument();
  });

  it("downloads the data", async () => {
    const createObjectURL = vi.fn(() => "blob:mock");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    server.use(http.get("*/api/v1/auth/account/export", () => HttpResponse.json({ users: [] })));
    renderTab();
    await userEvent.click(screen.getByRole("button", { name: "Descargar mis datos" }));
    expect(await screen.findByText("Descargamos una copia de tus datos.")).toBeInTheDocument();
    expect(createObjectURL).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it("deletes the account only with the password and a confirmation", async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post("*/api/v1/auth/account/delete", async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ message: "Eliminamos tu cuenta y todos tus datos." });
      }),
    );
    renderTab();
    const button = screen.getByRole("button", { name: "Eliminar mi cuenta" });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/^Tu contraseña/), "Password123!");
    await userEvent.click(button);
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancelar" }),
    );
    expect(bodies).toEqual([]);

    await userEvent.click(button);
    await userEvent.click(await screen.findByRole("button", { name: "Eliminar todo" }));
    expect(await screen.findByText("Home")).toBeInTheDocument();
    expect(screen.getByText("Eliminamos tu cuenta y todos tus datos.")).toBeInTheDocument();
    expect(bodies).toEqual([{ password: "Password123!" }]);
  });
});

describe("describeDevice", () => {
  it.each([
    [WINDOWS_CHROME, "Chrome en Windows"],
    [`${WINDOWS_CHROME} Edg/130.0.0.0`, "Edge en Windows"],
    [IPHONE_SAFARI, "Safari en iPhone"],
    ["curl/8.0", "Dispositivo desconocido"],
    [null, "Dispositivo desconocido"],
  ])("%s", (userAgent, expected) => {
    expect(describeDevice(userAgent)).toBe(expected);
  });
});
