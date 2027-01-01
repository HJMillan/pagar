import { type Browser, type BrowserContext, type Page, expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";

test("auth flow: login, session persistence across reload, update settings, and logout", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: /iniciar sesión/i }).first().click();
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText(ADMIN_EMAIL).first()).toBeVisible();

  // Reload confirms HttpOnly cookie session persists
  await page.reload();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText(ADMIN_EMAIL).first()).toBeVisible();

  // Update user settings (verifies CSRF header + DB persistence)
  await page.getByRole("link", { name: /ajustes/i }).first().click();
  await expect(page).toHaveURL(/\/settings$/);
  await page.getByLabel("Vista del dashboard").selectOption("cash");
  await page.getByRole("button", { name: /guardar cambios/i }).click();
  await expect(page.getByText("Ajustes guardados correctamente.")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Vista del dashboard")).toHaveValue("cash");

  // Logout clears cookies and protects /dashboard
  await page.getByRole("button", { name: /cerrar sesión/i }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});

async function openSession(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return { context, page };
}

/** The browser drops this cookie after 15 minutes: the next request must renew the session. */
async function expireAccess(context: BrowserContext): Promise<void> {
  await context.clearCookies({ name: "access_token" });
}

test("session renewal: several tabs and devices stay signed in", async ({ browser }) => {
  const phone = await openSession(browser);
  const laptop = await openSession(browser);
  const tabs = [laptop.page, await laptop.context.newPage(), await laptop.context.newPage()];
  await Promise.all(tabs.slice(1).map((tab) => tab.goto("/dashboard")));

  // Twice: a wrongly revoked session only shows up at the following renewal
  for (let round = 0; round < 2; round += 1) {
    await expireAccess(laptop.context);
    await Promise.all(tabs.map((tab) => tab.reload()));
    for (const tab of tabs) {
      await expect(tab.getByText(ADMIN_EMAIL).first()).toBeVisible();
    }
  }

  await expireAccess(phone.context);
  await phone.page.reload();
  await expect(phone.page.getByText(ADMIN_EMAIL).first()).toBeVisible();

  await laptop.context.close();
  await phone.context.close();
});

test("session renewal: saving after a long pause works", async ({ browser }) => {
  const { context, page } = await openSession(browser);
  await page.goto("/settings");
  await page.getByLabel("Vista del dashboard").selectOption("accrual");
  await expireAccess(context);
  await page.getByRole("button", { name: /guardar cambios/i }).click();
  await expect(page.getByText("Ajustes guardados correctamente.")).toBeVisible();
  await context.close();
});
