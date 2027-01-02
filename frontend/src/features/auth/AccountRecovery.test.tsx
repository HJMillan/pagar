import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { Toaster } from "@/components/ui/toast";
import { ForgotPasswordPage } from "@/features/auth/ForgotPasswordPage";
import { LoginPage } from "@/features/auth/LoginPage";
import { ResetPasswordPage } from "@/features/auth/ResetPasswordPage";
import { VerifyEmailNotice } from "@/features/auth/VerifyEmailNotice";
import { VerifyEmailPage } from "@/features/auth/VerifyEmailPage";
import { server } from "@/test/server";

const USER = {
  id: "00000000-0000-0000-0000-000000000001",
  name: "Ana",
  email: "ana@pag.ar",
  role: "user",
  email_verified: false,
  created_at: "2026-12-29T00:00:00Z",
};

function ShowHash() {
  return <output aria-label="hash">{useLocation().hash}</output>;
}

function renderAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <ShowHash />
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/notice" element={<VerifyEmailNotice />} />
        </Routes>
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  );
}

function mockAuth({ emailEnabled = true, user = null as object | null } = {}) {
  server.use(
    http.get("*/api/v1/auth/me", () =>
      user ? HttpResponse.json(user) : HttpResponse.json({ error: {} }, { status: 401 }),
    ),
    http.post("*/api/v1/auth/refresh", () => HttpResponse.json({ error: {} }, { status: 401 })),
    http.get("*/api/v1/auth/config", () =>
      HttpResponse.json({ public_registration_enabled: true, email_enabled: emailEnabled }),
    ),
  );
}

describe("account recovery", () => {
  it("offers it on the sign-in page only when the app can send emails", async () => {
    mockAuth({ emailEnabled: false });
    const { unmount } = renderAt("/login");
    await screen.findByRole("link", { name: "Crear cuenta" });
    expect(screen.queryByRole("link", { name: /olvidaste/i })).not.toBeInTheDocument();
    unmount();

    mockAuth();
    renderAt("/login");
    await userEvent.click(await screen.findByRole("link", { name: /olvidaste/i }));
    expect(await screen.findByRole("heading", { name: "Recuperar contraseña" })).toBeInTheDocument();
  });

  it("asks for the link and shows the answer of the server", async () => {
    mockAuth();
    let body: unknown;
    server.use(
      http.post("*/api/v1/auth/password-reset", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ message: "Si hay una cuenta, te enviamos un enlace." });
      }),
    );
    renderAt("/forgot-password");
    await userEvent.click(screen.getByRole("button", { name: "Enviar enlace" }));
    expect(await screen.findByText("Ingresá un email válido.")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Email"), "ana@pag.ar");
    await userEvent.click(screen.getByRole("button", { name: "Enviar enlace" }));
    expect(await screen.findByText("Si hay una cuenta, te enviamos un enlace.")).toBeVisible();
    expect(body).toEqual({ email: "ana@pag.ar" });
  });

  it("takes the token out of the address and changes the password", async () => {
    mockAuth();
    let body: unknown;
    server.use(
      http.post("*/api/v1/auth/password-reset/confirm", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ message: "Contraseña cambiada. Ya podés iniciar sesión." });
      }),
    );
    renderAt("/reset-password#token=abc.def");
    await waitFor(() => expect(screen.getByLabelText("hash")).toHaveTextContent(""));
    await userEvent.type(screen.getByLabelText(/^Contraseña nueva/), "Otra-clave-456");
    await userEvent.type(screen.getByLabelText(/^Repetí/), "distinta");
    await userEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
    expect(await screen.findByText("Las contraseñas no coinciden.")).toBeInTheDocument();
    expect(body).toBeUndefined();

    await userEvent.clear(screen.getByLabelText(/^Repetí/));
    await userEvent.type(screen.getByLabelText(/^Repetí/), "Otra-clave-456");
    await userEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
    expect(await screen.findByText(/Ya podés iniciar sesión/)).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Iniciar sesión" })).toBeInTheDocument();
    expect(body).toEqual({ token: "abc.def", new_password: "Otra-clave-456" });
  });

  it("offers another link when this one no longer works or is incomplete", async () => {
    mockAuth();
    server.use(
      http.post("*/api/v1/auth/password-reset/confirm", () =>
        HttpResponse.json(
          { error: { code: "AUTH_INVALID_LINK", message: "El enlace venció o ya se usó." } },
          { status: 400 },
        ),
      ),
    );
    const { unmount } = renderAt("/reset-password#token=viejo");
    await userEvent.type(screen.getByLabelText(/^Contraseña nueva/), "Otra-clave-456");
    await userEvent.type(screen.getByLabelText(/^Repetí/), "Otra-clave-456");
    await userEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
    expect(await screen.findByText("El enlace venció o ya se usó.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pedir un enlace nuevo" })).toBeInTheDocument();
    unmount();

    renderAt("/reset-password");
    expect(screen.getByRole("heading", { name: "El enlace está incompleto" })).toBeVisible();
  });

  it("verifies the email on opening the link", async () => {
    mockAuth();
    const tokens: unknown[] = [];
    server.use(
      http.post("*/api/v1/auth/email-verification/confirm", async ({ request }) => {
        tokens.push(await request.json());
        return HttpResponse.json({ message: "Email verificado." });
      }),
    );
    renderAt("/verify-email#token=abc");
    expect(await screen.findByText("Listo, tu email quedó verificado.")).toBeInTheDocument();
    expect(tokens).toEqual([{ token: "abc" }]);
  });

  it("reminds to verify until it is done", async () => {
    mockAuth({ user: USER });
    server.use(
      http.post("*/api/v1/auth/email-verification", () =>
        HttpResponse.json({ message: "Te enviamos un enlace para verificar tu email." }),
      ),
    );
    const { unmount } = renderAt("/notice");
    await userEvent.click(await screen.findByRole("button", { name: "Enviar enlace" }));
    expect(await screen.findByText(/^Te enviamos un enlace/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enlace enviado" })).toBeDisabled();
    unmount();

    let asked = false;
    mockAuth({ user: { ...USER, email_verified: true } });
    server.use(
      http.get("*/api/v1/auth/me", () => {
        asked = true;
        return HttpResponse.json({ ...USER, email_verified: true });
      }),
    );
    renderAt("/notice");
    await waitFor(() => expect(asked).toBe(true));
    expect(screen.queryByText(/Verificá tu email/)).not.toBeInTheDocument();
  });
});
