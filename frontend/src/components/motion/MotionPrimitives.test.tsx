import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CheckmarkDraw } from "@/components/motion/CheckmarkDraw";
import { DepthCarousel } from "@/components/motion/DepthCarousel";
import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { toast, Toaster } from "@/components/ui/toast";
import { applyThemeWithWipe } from "@/utils/theme";

describe("Motion & interaction primitives", () => {
  it("NumberOdometer renders exact accessible text and updates when value changes", () => {
    const { rerender } = render(<NumberOdometer value="$ 123.000,00" />);
    expect(screen.getByText("$ 123.000,00")).toBeInTheDocument();

    rerender(<NumberOdometer value="$ 153.000,00" />);
    expect(screen.getByText("$ 153.000,00")).toBeInTheDocument();
  });

  it("CheckmarkDraw renders svg circle and path", () => {
    const { container } = render(<CheckmarkDraw size={20} />);
    expect(container.querySelector("svg")).toBeInTheDocument();
    expect(container.querySelector("circle")).toBeInTheDocument();
    expect(container.querySelector("path")).toBeInTheDocument();
  });

  it("DepthCarousel keeps center card crisp and blurs side cards while navigating", async () => {
    const user = userEvent.setup();
    render(
      <DepthCarousel
        ariaLabel="Pruebas"
        items={[
          { id: "a", label: "Slide A", content: <div>Card A</div> },
          { id: "b", label: "Slide B", content: <div>Card B</div> },
          { id: "c", label: "Slide C", content: <div>Card C</div> },
        ]}
      />,
    );

    const cardA = screen.getByText("Card A").closest("[data-depth-position]");
    const cardB = screen.getByText("Card B").closest("[data-depth-position]");
    const cardC = screen.getByText("Card C").closest("[data-depth-position]");
    expect(cardA).toHaveAttribute("data-depth-position", "center");
    expect(cardB).toHaveAttribute("data-depth-position", "next");
    expect(cardC).toHaveAttribute("data-depth-position", "prev");

    await user.click(screen.getByRole("button", { name: "Tarjeta siguiente" }));
    expect(screen.getByText("Card B").closest("[data-depth-position]")).toHaveAttribute(
      "data-depth-position",
      "center",
    );
  });

  it("DepthCarousel clamps activeIndex when items shrink and balances 2-card preview on next", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <DepthCarousel
        ariaLabel="Tarjetas"
        items={[
          { id: "a", label: "Slide A", content: <div>Card A</div> },
          { id: "b", label: "Slide B", content: <div>Card B</div> },
          { id: "c", label: "Slide C", content: <div>Card C</div> },
        ]}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Tarjeta anterior" }));
    expect(screen.getByText("Card C").closest("[data-depth-position]")).toHaveAttribute(
      "data-depth-position",
      "center",
    );

    rerender(
      <DepthCarousel
        ariaLabel="Tarjetas"
        items={[
          { id: "a", label: "Slide A", content: <div>Card A</div> },
          { id: "b", label: "Slide B", content: <div>Card B</div> },
        ]}
      />,
    );

    expect(screen.getByText("Card B").closest("[data-depth-position]")).toHaveAttribute(
      "data-depth-position",
      "center",
    );
    expect(screen.getByText("Card A").closest("[data-depth-position]")).toHaveAttribute(
      "data-depth-position",
      "next",
    );
  });

  it("Toaster shows success toast with checkmark and dismisses on close button", async () => {
    const user = userEvent.setup();
    render(<Toaster />);
    act(() => {
      toast.success("Guardado con éxito.");
    });

    expect(await screen.findByText("Guardado con éxito.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cerrar notificación" }));
    await waitFor(() => {
      expect(screen.queryByText("Guardado con éxito.")).not.toBeInTheDocument();
    });
  });

  it("applyThemeWithWipe toggles .dark class and meta color-scheme safely without startViewTransition", () => {
    const meta = document.createElement("meta");
    meta.name = "color-scheme";
    meta.content = "light dark";
    document.head.appendChild(meta);

    applyThemeWithWipe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(meta.content).toBe("dark");

    applyThemeWithWipe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(meta.content).toBe("light");

    meta.remove();
  });
});
