import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";

test("exchange rates, USD expense preview, and historical immutability after rule change", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // 1. Load manual BNA Billete Venta 1000.0000 as admin
  await page.getByRole("link", { name: /cambio/i }).first().click();
  await expect(page).toHaveURL(/\/exchange-rates$/);

  await page.getByLabel("Compra").fill("980.0000");
  await page.getByLabel("Venta").fill("1000.0000");
  await page.getByRole("button", { name: /guardar cotización/i }).click();
  await expect(page.getByText("Cotización oficial guardada correctamente.")).toBeVisible();
  await expect(page.getByText("$ 1.000,00").first()).toBeVisible();

  // 2. Create USD expense: foreign_digital_service + own_usd -> USD 100,00 / $ 23.000,00 / $ 123.000,00
  await page.getByRole("link", { name: /gastos/i }).first().click();
  await expect(page).toHaveURL(/\/expenses$/);

  await page.getByRole("button", { name: /nuevo gasto/i }).click();
  await page.getByLabel("Moneda", { exact: true }).selectOption("USD");
  await page.getByLabel("Concepto", { exact: true }).fill("Steam Digital E2E");
  await page.getByLabel("Monto (USD)").fill("100.00");
  await page.getByLabel("Origen del gasto USD").selectOption("foreign_digital_service");
  await page.getByLabel("Liquidación").selectOption("own_usd");
  await page.getByRole("button", { name: /vista previa/i }).click();

  await expect(page.getByText("USD 100,00")).toBeVisible();
  await expect(page.getByText("$ 23.000,00")).toBeVisible();
  await expect(page.getByText("Total $ 123.000,00")).toBeVisible();

  await page.getByRole("button", { name: /guardar gasto/i }).click();
  await expect(page.getByText("Steam Digital E2E")).toBeVisible();
  await expect(page.getByText("$ 123.000,00")).toBeVisible();

  await page.reload();
  await expect(page.getByText("Steam Digital E2E")).toBeVisible();
  await expect(page.getByText("$ 123.000,00")).toBeVisible();

  // 3. Change IIBB_DIGITAL percentage from 2.00% -> 5.00% in Settings -> Reglas fiscales
  await page.getByRole("link", { name: /ajustes/i }).first().click();
  await expect(page).toHaveURL(/\/settings$/);

  await page.getByRole("tab", { name: /reglas fiscales/i }).click();
  const iibbInput = page.getByLabel(/Porcentaje IIBB Servicios Digitales/i);
  await expect(iibbInput).toBeVisible();
  await iibbInput.fill("5.00");
  await page.getByRole("button", { name: /Guardar IIBB Servicios Digitales/i }).click();
  await expect(page.getByText(/los gastos históricos no se modifican/i)).toBeVisible();

  // 4. Return to Expenses and verify the historical USD expense remained $ 123.000,00
  await page.getByRole("link", { name: /gastos/i }).first().click();
  await expect(page).toHaveURL(/\/expenses$/);
  await expect(page.getByText("Steam Digital E2E")).toBeVisible();
  await expect(page.getByText("$ 123.000,00")).toBeVisible();

  // 5. Editing only the note keeps the saved rate and taxes, also in the preview
  await page.getByRole("button", { name: "Editar Steam Digital E2E" }).click();
  await page.getByLabel("Notas (opcional)").fill("Solo cambia la nota");
  await page.getByRole("button", { name: /vista previa/i }).click();
  await expect(page.getByText("Total $ 123.000,00")).toBeVisible();
  await page.getByRole("button", { name: /guardar cambios/i }).click();
  await expect(page.getByText("Gasto actualizado correctamente.")).toBeVisible();
  await expect(page.getByText("$ 123.000,00")).toBeVisible();

  // Clean up test expense so subsequent alphabetical specs see an empty ledger
  await page.getByRole("button", { name: "Eliminar Steam Digital E2E" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Eliminar" }).click();
  await expect(page.getByText("Steam Digital E2E", { exact: true })).not.toBeVisible();
});
