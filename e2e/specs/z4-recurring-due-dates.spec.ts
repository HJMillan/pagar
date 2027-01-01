import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";

test("v1.5 recurring subscriptions, reminders, and unified due dates calendar", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // 1. Navigate to Vencimientos
  await page.getByRole("link", { name: /vencimientos/i }).first().click();
  await expect(page).toHaveURL(/\/due-dates$/);

  // 2. Create a manual recurring subscription (ARS) for 2026-12-30
  await page.getByRole("button", { name: "Nuevo recurrente" }).click();
  await page.getByLabel("Concepto", { exact: true }).fill("Spotify E2E");
  await page.getByLabel("Tipo", { exact: true }).selectOption("subscription");
  await page.getByLabel("Importe", { exact: true }).fill("5000");
  await page.getByLabel("Fecha de inicio", { exact: true }).fill("2026-12-30");
  await page.getByLabel("Próximo vencimiento", { exact: true }).fill("2026-12-30");
  await page.getByRole("button", { name: "Crear recurrente" }).click();
  await expect(page.getByText("Spotify E2E", { exact: true })).toBeVisible();

  // 3. Create a manual reminder for 2026-12-31
  await page.getByRole("button", { name: "Nuevo recordatorio" }).click();
  await page.getByLabel("Título", { exact: true }).fill("Renovar licencia E2E");
  await page.getByLabel("Fecha de vencimiento", { exact: true }).fill("2026-12-31");
  await page.getByLabel("Importe estimado (opcional)").fill("12000");
  await page.getByRole("button", { name: "Crear recordatorio" }).click();
  await expect(page.getByText("Renovar licencia E2E", { exact: true })).toBeVisible();

  // 4. Unified calendar view shows both events
  await page.getByRole("tab", { name: "Calendario" }).click();
  await page.getByLabel("Mes del calendario").fill("2026-12");
  await expect(page.getByText("Spotify E2E", { exact: true })).toBeVisible();
  await expect(page.getByText("Renovar licencia E2E", { exact: true })).toBeVisible();

  // 5. Register recurring expense in 1 click adjusting amount to 6200
  const spotifyRow = page.locator("div").filter({ hasText: /^Spotify E2E/ }).first();
  await spotifyRow.getByRole("button", { name: "Registrar" }).click();
  await page.getByLabel("Importe real (ARS)").fill("6200");
  await page.getByRole("button", { name: "Confirmar gasto" }).click();
  await expect(page.getByText(/Spotify E2E.*registrado/i)).toBeVisible();

  // 6. Complete reminder from calendar and verify status in Recordatorios tab
  const reminderRow = page.locator("div").filter({ hasText: /^Renovar licencia E2E/ }).first();
  await reminderRow.getByRole("button", { name: "Completar" }).click();
  await expect(page.getByText(/Renovar licencia E2E.*completado/i)).toBeVisible();

  await page.getByRole("tab", { name: "Recordatorios" }).click();
  await expect(page.getByText("Renovar licencia E2E", { exact: true })).toBeVisible();
  await expect(page.getByText("Completado", { exact: true }).first()).toBeVisible();

  // 7. Verify generated expense appears in /expenses
  await page.getByRole("link", { name: /gastos/i }).first().click();
  await expect(page).toHaveURL(/\/expenses$/);
  await page.getByLabel("Filtrar por mes").fill("2026-12");
  await expect(page.getByText("Spotify E2E", { exact: true })).toBeVisible();
  await expect(page.getByText("$ 6.200,00").first()).toBeVisible();
});
