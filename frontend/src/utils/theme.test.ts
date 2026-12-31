import { afterEach, describe, expect, it, vi } from "vitest";

import { applyThemeDom, applyThemeWithWipe, resolveIsDark } from "@/utils/theme";

const originalMatchMedia = window.matchMedia;
const originalStartViewTransition = document.startViewTransition;
const originalAnimate = document.documentElement.animate;

function mockMatchMedia(matcher: (query: string) => boolean): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: matcher(query),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    })),
  });
}

afterEach(() => {
  document.documentElement.classList.remove("dark");
  document.head.querySelector('meta[name="color-scheme"]')?.remove();
  localStorage.clear();
  vi.restoreAllMocks();

  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
  Object.defineProperty(document, "startViewTransition", {
    configurable: true,
    writable: true,
    value: originalStartViewTransition,
  });
  Object.defineProperty(document.documentElement, "animate", {
    configurable: true,
    writable: true,
    value: originalAnimate,
  });
});

describe("theme utilities", () => {
  it("resolves dark/light/system preferences accurately", () => {
    expect(resolveIsDark("dark")).toBe(true);
    expect(resolveIsDark("light")).toBe(false);

    mockMatchMedia((query) => query.includes("prefers-color-scheme: dark"));
    expect(resolveIsDark("system")).toBe(true);

    mockMatchMedia(() => false);
    expect(resolveIsDark("system")).toBe(false);
  });

  it("updates root class, color-scheme meta tag, and localStorage", () => {
    const meta = document.createElement("meta");
    meta.name = "color-scheme";
    document.head.appendChild(meta);

    mockMatchMedia(() => false);

    applyThemeDom("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(meta.content).toBe("dark");
    expect(localStorage.getItem("pagar-theme")).toBe("dark");

    applyThemeDom("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(meta.content).toBe("light");
    expect(localStorage.getItem("pagar-theme")).toBe("light");

    applyThemeDom("system");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(meta.content).toBe("light dark");
    expect(localStorage.getItem("pagar-theme")).toBeNull();
  });

  it("falls back to direct DOM update when startViewTransition is unavailable", () => {
    mockMatchMedia(() => false);
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      writable: true,
      value: undefined,
    });

    applyThemeWithWipe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("runs view transition clip-path animation when supported and motion allowed", async () => {
    mockMatchMedia((query) => query.includes("prefers-reduced-motion: no-preference"));

    const animateMock = vi.fn();
    Object.defineProperty(document.documentElement, "animate", {
      configurable: true,
      writable: true,
      value: animateMock,
    });

    const startViewTransitionMock = vi.fn((cb: () => void) => {
      cb();
      return {
        ready: Promise.resolve(),
        finished: Promise.resolve(),
        updateCallbackDone: Promise.resolve(),
        skipTransition: vi.fn(),
        types: new Set<string>(),
      } as ViewTransition;
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      writable: true,
      value: startViewTransitionMock,
    });

    applyThemeWithWipe("dark", { x: 100, y: 50 });
    await Promise.resolve();
    await Promise.resolve();

    expect(startViewTransitionMock).toHaveBeenCalledTimes(1);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(animateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        clipPath: [
          "circle(0px at 100px 50px)",
          expect.stringMatching(/^circle\([\d.]+px at 100px 50px\)$/),
        ],
      }),
      expect.objectContaining({
        pseudoElement: "::view-transition-new(root)",
      }),
    );
  });
});
