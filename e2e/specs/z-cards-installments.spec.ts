import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";

test("cards flow: create card, 5/12 USD plan, confirm statement, mark paid, reload", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // Navigate to Tarjetas
  await page.getByRole("link", { name: /tarjetas/i }).first().click();
  await expect(page).toHaveURL(/\/cards$/);

  // 1. Create Visa Galicia
  await page.getByLabel("Nombre", { exact: true }).fill("Visa Galicia");
  await page.getByRole("button", { name: /agregar tarjeta/i }).click();
  await expect(page.getByText(/Visa Galicia.*agregada/i)).toBeVisible();

  // 2. Create USD in-progress plan 5/12 (uses BNA rate seeded by exchange-usd.spec.ts)
  await page.getByRole("tab", { name: "Cuotas y compromisos" }).click();
  await page.getByLabel("Concepto", { exact: true }).fill("MacBook E2E");
  await page.getByLabel("Moneda", { exact: true }).selectOption("USD");
  await page.getByLabel(/Total \(USD\)/i).fill("1200.00");
  await page.getByLabel("Cuota inicial").fill("5");
  await page.getByLabel("Año 1er resumen").fill("2026");
  await page.getByLabel("Mes 1er resumen").fill("12");
  await page.getByRole("button", { name: /crear plan de cuotas/i }).click();
  await expect(page.getByText("Plan de cuotas creado correctamente.")).toBeVisible();
  await expect(page.getByText("MacBook E2E")).toBeVisible();
  await expect(page.getByText("Desde 5/12")).toBeVisible();

  // 3. Switch to Resúmenes, confirm Dec 2026 with official rate 1050.0000, mark paid
  await page.getByRole("tab", { name: "Resúmenes" }).click();
  const decCard = page.getByRole("article", { name: "Resumen Visa Galicia 12/2026" });
  await expect(decCard).toBeVisible();

  await decCard.getByLabel("Cotización oficial resumen (12/2026)").fill("1050.0000");
  await decCard.getByRole("button", { name: /confirmar cotización usd/i }).click();
  await expect(page.getByText("Resumen 12/2026 confirmado.")).toBeVisible();

  await decCard.getByRole("button", { name: /marcar pagado/i }).click();
  await expect(page.getByText("Resumen 12/2026 marcado como pagado.")).toBeVisible();

  // Reload and verify paid status persists
  await page.reload();
  await page.getByRole("tab", { name: "Resúmenes" }).click();
  const decCardReloaded = page.getByRole("article", { name: "Resumen Visa Galicia 12/2026" });
  await expect(decCardReloaded.getByRole("button", { name: /reabrir/i })).toBeVisible();
});
