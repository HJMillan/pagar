import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";

const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

const PUBLIC_PAGES = [
  "/",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password#token=any",
  "/verify-email",
  "/help",
  "/help#gasto-en-dolares",
  "/terms",
  "/privacy",
];
const APP_PAGES = [
  "/dashboard",
  "/expenses",
  "/cards",
  "/budgets",
  "/incomes",
  "/due-dates",
  "/exchange-rates",
  "/statistics",
  "/settings",
];

const SCREENS = [
  { name: "phone", viewport: { width: 360, height: 780 } },
  { name: "desktop", viewport: { width: 1280, height: 800 } },
];

/** Each problem as "where: rule on element", so a failure says what to fix. */
async function findProblems(page: Page, where: string): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_AA).analyze();
  return violations.flatMap(({ id, nodes }) =>
    nodes.map((node) => `${where}: ${id} on ${node.target.join(" ")}`),
  );
}

async function waitUntilLoaded(page: Page): Promise<void> {
  await expect(page.getByText(/^Cargando/)).toHaveCount(0);
  await expect(page.locator(".animate-pulse, .animate-spin")).toHaveCount(0);
}

async function openPage(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator("h1").first()).toBeVisible();
  await waitUntilLoaded(page);
}

for (const { name, viewport } of SCREENS) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`every page meets WCAG AA: ${name}, ${colorScheme}`, async ({ browser }) => {
      test.setTimeout(90_000);
      // Without motion, no text is measured halfway through a fade
      const context = await browser.newContext({ viewport, colorScheme, reducedMotion: "reduce" });
      const page = await context.newPage();
      const problems: string[] = [];

      for (const path of PUBLIC_PAGES) {
        await openPage(page, path);
        problems.push(...(await findProblems(page, path)));
      }

      await page.goto("/login");
      await page.getByLabel("Email").fill(ADMIN_EMAIL);
      await page.getByLabel("Contraseña").fill(ADMIN_PASSWORD);
      await page.getByRole("button", { name: /iniciar sesión/i }).click();
      await expect(page).toHaveURL(/\/dashboard$/);
      for (const path of APP_PAGES) {
        await openPage(page, path);
        problems.push(...(await findProblems(page, path)));
        for (const tab of (await page.getByRole("tab", { selected: false }).all()).reverse()) {
          const tabName = await tab.textContent();
          await tab.click();
          await waitUntilLoaded(page);
          problems.push(...(await findProblems(page, `${path}, ${tabName}`)));
        }
      }

      await openPage(page, "/expenses?new=1");
      await page.getByRole("button", { name: /más opciones/i }).click();
      problems.push(...(await findProblems(page, "expense form")));
      await openPage(page, "/expenses");
      await page.getByRole("button", { name: "Más acciones" }).click();
      await expect(page.getByRole("menuitem", { name: "Importar CSV" })).toBeVisible();
      problems.push(...(await findProblems(page, "actions menu")));
      await page.getByRole("menuitem", { name: "Plantillas" }).click();
      await expect(page.getByLabel("Monto sugerido")).toBeVisible();
      problems.push(...(await findProblems(page, "templates")));

      expect(problems).toEqual([]);
      await context.close();
    });
  }
}
