import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";

test("auth flow: login, session persistence across reload, update settings, and logout", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /iniciar sesión/i }).first().click();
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
