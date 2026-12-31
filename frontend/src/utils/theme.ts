export type ThemePreference = "light" | "dark" | "system";

const THEME_STORAGE_KEY = "pagar-theme";

function prefersSystemDark(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

export function resolveIsDark(theme: ThemePreference): boolean {
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return prefersSystemDark();
}

export function applyThemeDom(theme: ThemePreference): void {
  if (typeof document === "undefined") {
    return;
  }
  const root = document.documentElement;
  root.classList.toggle("dark", resolveIsDark(theme));

  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = theme === "light" || theme === "dark" ? theme : "light dark";
  }

  try {
    if (theme === "light" || theme === "dark") {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } else {
      localStorage.removeItem(THEME_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors (private mode / blocked storage)
  }
}

function readStoredTheme(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
}

/** The public Home is dark unless the visitor picked light. */
export function isHomeDark(): boolean {
  return readStoredTheme() !== "light";
}

/**
 * Shows the Home in its own default without saving it as a preference.
 * Returns the cleanup that gives the rest of the site its theme back.
 */
export function applyHomeTheme(): () => void {
  if (readStoredTheme() !== "system") return () => {};
  document.documentElement.classList.add("dark");
  document
    .querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
    ?.setAttribute("content", "dark");
  return () => {
    if (readStoredTheme() === "system") applyThemeDom("system");
  };
}

type WipeOrigin = { x: number; y: number } | HTMLElement | null | undefined;

function resolveOriginPoint(origin: WipeOrigin): { x: number; y: number } {
  if (!origin) {
    return {
      x: typeof window !== "undefined" ? window.innerWidth - 36 : 0,
      y: 32,
    };
  }
  if ("getBoundingClientRect" in origin) {
    const rect = origin.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  }
  return origin;
}

export function applyThemeWithWipe(theme: ThemePreference, origin?: WipeOrigin): void {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return;
  }

  const allowMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: no-preference)").matches;

  const currentDark = document.documentElement.classList.contains("dark");
  const nextDark = resolveIsDark(theme);

  if (
    typeof document.startViewTransition !== "function" ||
    !allowMotion ||
    currentDark === nextDark
  ) {
    applyThemeDom(theme);
    return;
  }

  const { x, y } = resolveOriginPoint(origin);
  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );

  const transition = document.startViewTransition(() => {
    applyThemeDom(theme);
  });

  void transition.ready
    .then(() => {
      if (typeof document.documentElement.animate === "function") {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 480,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            pseudoElement: "::view-transition-new(root)",
          },
        );
      }
    })
    .catch(() => {
      // Transition aborted or unsupported pseudoElement — theme DOM is already updated.
    });
}
