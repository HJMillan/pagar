import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it } from "vitest";

import { ProtectedRoute } from "@/components/layout/ProtectedRoute";
import { ROUTES } from "@/config/routes";
import { server } from "@/test/server";

it("offers to retry instead of the login when the server cannot answer", async () => {
  let me = 503;
  server.use(http.get("*/api/v1/auth/me", () => HttpResponse.json({}, { status: me })));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/private"]}>
        <Routes>
          <Route path="/private" element={<ProtectedRoute>Privado</ProtectedRoute>} />
          <Route path={ROUTES.login} element="Pantalla de ingreso" />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos verificar tu sesión");

  me = 401;
  server.use(http.post("*/api/v1/auth/refresh", () => HttpResponse.json({}, { status: 401 })));
  await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  expect(await screen.findByText("Pantalla de ingreso")).toBeInTheDocument();
});
