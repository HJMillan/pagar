import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";

test("dashboard accrual vs cash and atomic CSV import", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // Switch Dashboard to Dec 2026 and toggle Devengado vs Caja
  await page.getByLabel("Seleccionar período").fill("2026-12");
  await expect(page.getByRole("tab", { name: "Devengado" })).toBeVisible();
  await page.getByRole("tab", { name: "Caja" }).click();
  await expect(page.getByText("Vista: Caja")).toBeVisible();
  await page.getByRole("tab", { name: "Devengado" }).click();
  await expect(page.getByText("Vista: Devengado")).toBeVisible();

  // Open Statistics page
  await page.getByRole("link", { name: /estadísticas/i }).first().click();
  await expect(page).toHaveURL(/\/statistics$/);
  await expect(page.getByText("Evolución mensual")).toBeVisible();

  // Go to Expenses and test atomic CSV import (fail then succeed)
  await page.getByRole("link", { name: /gastos/i }).first().click();
  await expect(page).toHaveURL(/\/expenses$/);

  await page.getByRole("button", { name: "Más acciones" }).click();
  await page.getByRole("menuitem", { name: "Importar CSV" }).click();
  const invalidCsv = [
    "expense_date,concept,amount,currency,payment_method,category_name,tag_names,card_name,expense_origin,usd_settlement,manual_exchange_rate,notes",
    "2026-12-01,CSV OK 1,1500.00,ARS,cash,Alimentación,,,,,,",
    "2026-12-02,CSV Fail,2500.00,ARS,cash,NoExiste,,,,,,",
  ].join("\n");

  await page.getByLabel("Archivo CSV").setInputFiles({
    name: "invalid.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(invalidCsv, "utf-8"),
  });
  await page.getByRole("button", { name: /importar archivo/i }).click();
  await expect(page.getByText("category_name")).toBeVisible();
  await expect(page.getByText("La categoría 'NoExiste' no existe.")).toBeVisible();

  // Now upload a valid CSV
  const validCsv = [
    "expense_date,concept,amount,currency,payment_method,category_name,tag_names,card_name,expense_origin,usd_settlement,manual_exchange_rate,notes",
    "2026-12-03,Panaderia Importada E2E,4200.00,ARS,debit,Alimentación,,,,,,",
  ].join("\n");

  await page.getByLabel("Archivo CSV").setInputFiles({
    name: "valid.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(validCsv, "utf-8"),
  });
  await page.getByRole("button", { name: /importar archivo/i }).click();
  await expect(page.getByText(/Se importaron 1 gastos/i)).toBeVisible();
  // The list opens on the current month, and the imported expense is from December 2026
  await page.getByLabel("Buscar por concepto").fill("Panaderia Importada E2E");
  await page.getByRole("button", { name: "Buscar en todas las fechas" }).click();
  await expect(page.getByText("Panaderia Importada E2E", { exact: true })).toBeVisible();

  // The filters are still there after visiting another screen
  await page.getByRole("link", { name: "Dashboard", exact: true }).first().click();
  await page.getByLabel("Seleccionar período").fill("2026-12");
  await expect(page.getByRole("link", { name: /Panaderia Importada E2E/ })).toBeVisible();
  await page.getByRole("link", { name: "Gastos", exact: true }).first().click();
  await expect(page.getByLabel("Buscar por concepto")).toHaveValue("Panaderia Importada E2E");

  // A recent expense of the Dashboard opens ready to edit, in its month
  await page.getByRole("link", { name: "Dashboard", exact: true }).first().click();
  await page.getByLabel("Seleccionar período").fill("2026-12");
  await page.getByRole("link", { name: /Panaderia Importada E2E/ }).click();
  await expect(page.getByLabel("Concepto", { exact: true })).toHaveValue("Panaderia Importada E2E");
  await expect(page.getByText(/encontrados? en diciembre de 2026/)).toBeVisible();
});
