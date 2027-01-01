import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AnimatePresence } from "motion/react";
import { describe, expect, it, vi } from "vitest";

import { CheckmarkDraw } from "@/components/motion/CheckmarkDraw";
import { DepthCarousel } from "@/components/motion/DepthCarousel";
import { NumberOdometer } from "@/components/motion/NumberOdometer";
import { SwipeActionRow } from "@/components/motion/SwipeActionRow";
import { toast, Toaster } from "@/components/ui/toast";
import { applyThemeWithWipe } from "@/utils/theme";

describe("Motion & interaction primitives", () => {
  it("NumberOdometer renders exact accessible text and updates when value changes", () => {
    const { rerender } = render(<NumberOdometer value="$ 123.000,00" />);
    expect(screen.getByText("$ 123.000,00")).toBeInTheDocument();

    rerender(<NumberOdometer value="$ 153.000,00" />);
    expect(screen.getByText("$ 153.000,00")).toBeInTheDocument();
  });

  const visibleDigits = (container: HTMLElement) =>
    Array.from(container.querySelectorAll<HTMLElement>("span.flex-col"))
      .map((strip) => {
        const offset = /translateY\((-?[\d.]+)em\)/.exec(strip.style.transform)?.[1] ?? "0";
        return Math.round(Math.abs(Number(offset)) / 1.15);
      })
      .join("");

  it("NumberOdometer rolls up from zero when it appears and lands on the exact digits", async () => {
    const { container } = render(<NumberOdometer value="$ 2.905,31" />);
    expect(visibleDigits(container)).toBe("000000");
    await waitFor(() => expect(visibleDigits(container)).toBe("290531"), { timeout: 3000 });
  });

  it("NumberOdometer rolls even inside a presence that skips its own first animation", () => {
    const { container } = render(
      <AnimatePresence initial={false}>
        <NumberOdometer key="total" value="$ 153" />
      </AnimatePresence>,
    );
    expect(visibleDigits(container)).toBe("000");
  });

  it("NumberOdometer shows the final digits right away inside lists", () => {
    const { container } = render(<NumberOdometer value="$ 2.905,31" rollOnMount={false} />);
    expect(visibleDigits(container)).toBe("290531");
  });

  it("NumberOdometer holds at zero while waiting but still announces the value", async () => {
    const { container, rerender } = render(<NumberOdometer value="$ 153" waiting />);
    expect(screen.getByText("$ 153")).toBeInTheDocument();
    expect(visibleDigits(container)).toBe("000");
    rerender(<NumberOdometer value="$ 153" />);
    await waitFor(() => expect(visibleDigits(container)).toBe("153"), { timeout: 3000 });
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

  it("Toaster evicts oldest toast cleanly when more than 5 are pushed", async () => {
    render(<Toaster />);
    act(() => {
      for (let i = 1; i <= 6; i += 1) {
        toast.info(`Aviso ${i}`);
      }
    });

    expect(screen.queryByText("Aviso 1")).not.toBeInTheDocument();
    expect(await screen.findByText("Aviso 6")).toBeInTheDocument();
  });

  it("Toaster keeps a notice with an action open while the person is on it", async () => {
    vi.useFakeTimers();
    try {
      const onClick = vi.fn();
      render(<Toaster />);
      act(() => {
        toast.success("Gasto eliminado.", { label: "Deshacer", onClick });
      });
      const button = screen.getByRole("button", { name: "Deshacer" });
      // A plain notice would be gone by now
      act(() => void vi.advanceTimersByTime(9_000));
      act(() => button.focus());
      act(() => void vi.advanceTimersByTime(60_000));
      expect(button).toBeInTheDocument();
      fireEvent.click(button);
      expect(onClick).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("DepthCarousel hides navigation controls when only 1 item is present", () => {
    render(
      <DepthCarousel
        ariaLabel="Única tarjeta"
        items={[{ id: "only", label: "Solo", content: <div>Single Card</div> }]}
      />,
    );
    expect(screen.getByText("Single Card")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tarjeta siguiente" })).not.toBeInTheDocument();
  });

  it("SwipeActionRow renders trailing rail on coarse touch pointers and skips drag on desktop", () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes("pointer: coarse"),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });

    try {
      const { unmount } = render(
        <SwipeActionRow
          actions={[{ label: "Borrar", icon: <span>X</span>, variant: "destructive", onClick: () => {} }]}
        >
          <div>Fila táctil</div>
        </SwipeActionRow>,
      );
      expect(screen.getByText("Fila táctil")).toBeInTheDocument();
      expect(screen.getByText("Borrar")).toBeInTheDocument();
      unmount();
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      });
    }
  });
});
