import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";

test("v1.5 budgets, incomes without taxes, and dashboard balance", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // 1. Create general budget for Dec 2026 (low limit so existing expenses trigger Excedido)
  await page.getByRole("link", { name: /presupuestos/i }).first().click();
  await expect(page).toHaveURL(/\/budgets$/);
  // The URL changes before the new page replaces the old one, whose period field has the same label.
  await expect(page.getByRole("heading", { name: "Presupuestos", level: 1 })).toBeVisible();
  await page.getByLabel("Seleccionar período").fill("2026-12");
  // auth.spec stores "cash" as the default view; budgets must be checked on accrual here.
  await page.getByRole("tab", { name: "Devengado" }).click();

  await page.getByRole("button", { name: /nuevo presupuesto/i }).click();
  await page.getByLabel("Límite mensual (ARS)").fill("100000");
  await page.getByLabel("Alerta al (%)").fill("80");
  await page.getByRole("button", { name: /crear presupuesto/i }).click();

  await expect(page.getByText("Presupuesto general")).toBeVisible();
  await expect(page.getByText("Excedido")).toBeVisible();

  // 2. Navigate to Ingresos and register an ARS salary + USD freelance income
  await page.getByRole("link", { name: /ingresos/i }).first().click();
  await expect(page).toHaveURL(/\/incomes$/);
  await expect(page.getByRole("heading", { name: "Ingresos", level: 1 })).toBeVisible();
  await page.getByLabel("Seleccionar período").fill("2026-12");

  await page.getByRole("button", { name: /nuevo ingreso/i }).click();
  await page.getByLabel("Concepto", { exact: true }).fill("Sueldo E2E");
  await page.getByLabel("Fecha").fill("2026-12-01");
  await page.getByLabel("Monto").fill("1000000");
  await page.getByRole("button", { name: /registrar ingreso/i }).click();
  await expect(page.getByText("Sueldo E2E", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: /nuevo ingreso/i }).click();
  await page.getByLabel("Concepto", { exact: true }).fill("Freelance USD E2E");
  await page.getByLabel("Tipo").selectOption("freelance");
  await page.getByLabel("Moneda", { exact: true }).selectOption("USD");
  await page.getByLabel("Fecha").fill("2026-12-05");
  await page.getByLabel("Monto").fill("500");
  await page.getByLabel("Cotización manual (opcional)").fill("1000");
  await page.getByRole("button", { name: /calcular vista previa/i }).click();
  await expect(page.getByText("Vista previa sin impuestos: $ 500.000,00")).toBeVisible();
  await page.getByRole("button", { name: /registrar ingreso/i }).click();
  await expect(page.getByText("Freelance USD E2E", { exact: true })).toBeVisible();

  // Verify balance reflects 1,500,000.00 total income
  await expect(page.getByText("$ 1.500.000,00").first()).toBeVisible();

  // 3. Dashboard shows Balance mensual and Alertas de presupuesto
  await page.getByRole("link", { name: /dashboard/i }).first().click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  await page.getByLabel("Seleccionar período").fill("2026-12");
  await page.getByRole("tab", { name: "Devengado" }).click();
  await expect(page.getByText("Balance mensual")).toBeVisible();
  await expect(page.getByText("$ 1.500.000,00").first()).toBeVisible();
  await expect(page.getByText("Alertas de presupuesto")).toBeVisible();
  await expect(page.getByText(/Excedido \(/i)).toBeVisible();
});
