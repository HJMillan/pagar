import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";

test("expenses flow: create with preview, edit, repeat, template, delete, reload", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole("link", { name: /gastos/i }).first().click();
  await expect(page).toHaveURL(/\/expenses$/);

  // Create expense in ARS with backend preview
  await page.getByRole("button", { name: /nuevo gasto/i }).click();
  await page.getByLabel("Concepto", { exact: true }).fill("Supermercado Día");
  await page.getByLabel("Monto (ARS)").fill("12500.50");
  await expect(page.getByText("Total $ 12.500,50")).toBeVisible();
  await page.getByRole("button", { name: /guardar gasto/i }).click();

  await expect(page.getByText("Supermercado Día")).toBeVisible();
  await expect(page.getByText("$ 12.500,50")).toBeVisible();

  // Edit expense
  await page.getByRole("button", { name: "Editar Supermercado Día" }).click();
  await page.getByLabel("Concepto", { exact: true }).fill("Supermercado Carrefour");
  await page.getByLabel("Monto (ARS)").fill("18000.00");
  await page.getByRole("button", { name: /guardar cambios/i }).click();
  await expect(page.getByText("Supermercado Carrefour")).toBeVisible();
  await expect(page.getByText("$ 18.000,00")).toBeVisible();

  // Repeat expense: opens a prefilled form, and saving it creates a second row
  await page.getByRole("button", { name: "Repetir Supermercado Carrefour" }).first().click();
  await expect(page.getByLabel("Concepto", { exact: true })).toHaveValue("Supermercado Carrefour");
  await expect(page.getByText("1 gasto encontrado")).toBeVisible();
  await page.getByRole("button", { name: /guardar gasto/i }).click();
  await expect(page.getByText("2 gastos encontrados")).toBeVisible();

  // Create template and use it to prefill a new expense
  await page.getByRole("button", { name: "Más acciones" }).click();
  await page.getByRole("menuitem", { name: "Plantillas" }).click();
  await page.getByLabel("Nombre", { exact: true }).fill("Café oficina");
  await page.getByLabel("Concepto", { exact: true }).fill("Café espresso");
  await page.getByLabel("Monto sugerido").fill("3500.00");
  await page.getByRole("button", { name: /guardar plantilla/i }).click();
  // exact: the success toast also mentions the template name.
  await expect(page.getByText("Café oficina", { exact: true })).toBeVisible();

  // Edit the template: without an amount, the form asks for it
  await page.getByRole("button", { name: "Editar plantilla Café oficina" }).click();
  await page.getByLabel("Monto sugerido").fill("");
  await page.getByRole("button", { name: /guardar cambios/i }).click();
  await expect(page.getByRole("button", { name: /guardar plantilla/i })).toBeVisible();
  await page.getByRole("button", { name: /^usar$/i }).click();
  await expect(page.getByLabel("Monto (ARS)")).toHaveValue("");
  await page.getByLabel("Monto (ARS)").fill("3500.00");
  await expect(page.getByLabel("Concepto", { exact: true })).toHaveValue("Café espresso");
  await page.getByRole("button", { name: /guardar gasto/i }).click();
  await expect(page.getByText("3 gastos encontrados")).toBeVisible();

  // Delete one expense, undo it, delete it again and confirm persistence after reload
  await page.getByRole("button", { name: "Eliminar Café espresso" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Eliminar" }).click();
  await expect(page.getByText("2 gastos encontrados")).toBeVisible();
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(page.getByText("3 gastos encontrados")).toBeVisible();
  await page.getByRole("button", { name: "Eliminar Café espresso" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Eliminar" }).click();
  await expect(page.getByText("2 gastos encontrados")).toBeVisible();

  await page.reload();
  await expect(page.getByText("2 gastos encontrados")).toBeVisible();
});
