import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LegalAcceptance, LegalLinks } from "@/features/legal/LegalLinks";

const config = vi.hoisted(() => ({ legalOwner: null as object | null }));
vi.mock("@/config/env", () => ({ env: config }));

function renderLinks() {
  render(
    <MemoryRouter>
      <LegalLinks />
      <LegalAcceptance />
    </MemoryRouter>,
  );
}

describe("legal links", () => {
  beforeEach(() => {
    config.legalOwner = null;
  });

  it("stay hidden while the pages are a draft", () => {
    renderLinks();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("lead to both pages, in a new tab from the sign-up form", () => {
    config.legalOwner = { name: "Ana", address: "Calle 123", email: "hola@example.com" };
    renderLinks();
    expect(screen.getByRole("link", { name: "Términos" })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: "Privacidad" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "Política de privacidad" })).toHaveAttribute(
      "target",
      "_blank",
    );
  });
});
