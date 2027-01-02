import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const OWNER = { name: "Ana Prueba", address: "Calle 123, CABA", email: "hola@example.com" };

async function renderPage(
  page: "PrivacyPage" | "TermsPage",
  config: { legalOwner?: typeof OWNER; sentryDsn?: string } = {},
) {
  vi.resetModules();
  vi.doMock("@/config/env", () => ({ env: { legalOwner: null, sentryDsn: "", ...config } }));
  const Page =
    page === "PrivacyPage"
      ? (await import("@/features/legal/PrivacyPage")).PrivacyPage
      : (await import("@/features/legal/TermsPage")).TermsPage;
  return render(
    <MemoryRouter>
      <Page />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.doUnmock("@/config/env");
  vi.resetModules();
});

describe("legal pages", () => {
  it.each(["PrivacyPage", "TermsPage"] as const)(
    "%s is marked as a draft until the owner is configured",
    async (page) => {
      const { unmount } = await renderPage(page);
      expect(screen.getByText("Borrador")).toBeInTheDocument();
      expect(screen.getByText(/\[domicilio\]/)).toBeInTheDocument();
      unmount();

      const { container } = await renderPage(page, { legalOwner: OWNER });
      expect(screen.queryByText("Borrador")).not.toBeInTheDocument();
      expect(screen.getByText(/Ana Prueba, con domicilio en Calle 123, CABA/)).toBeInTheDocument();
      expect(screen.getAllByRole("link", { name: OWNER.email })[0]).toHaveAttribute(
        "href",
        "mailto:hola@example.com",
      );
      expect(container.textContent).not.toMatch(/\[[^\]]+\]/);
    },
  );

  it("includes the notice that the control agency requires, word by word", async () => {
    await renderPage("PrivacyPage");
    // Resolución AAIP 14/2018, article 3
    expect(
      screen.getByText(
        "La AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.",
      ),
    ).toBeInTheDocument();
  });

  it("says that it is free today and that nobody is charged without accepting it", async () => {
    await renderPage("TermsPage");
    expect(screen.getByText(/Hoy pag\.ar es gratis.*sin que lo aceptes\./)).toBeInTheDocument();
  });

  it("names the error reports only when they are on", async () => {
    const { unmount } = await renderPage("PrivacyPage");
    expect(screen.queryByText(/Sentry/)).not.toBeInTheDocument();
    unmount();
    await renderPage("PrivacyPage", { sentryDsn: "https://key@example.com/1" });
    expect(screen.getByText(/Sentry/)).toBeInTheDocument();
  });
});
