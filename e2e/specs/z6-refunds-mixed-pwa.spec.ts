import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";

test("v1.5 refunds, mixed USD statement confirm, and PWA manifest/sw", async ({
  page,
  request,
}) => {
  // 1. Verify PWA manifest, PNG icons, and Service Worker are served
  const manifestResp = await request.get("/manifest.webmanifest");
  expect(manifestResp.status()).toBe(200);
  const manifest = await manifestResp.json();
  const iconSrcs = (manifest.icons as Array<{ src: string }>).map((i) => i.src);
  expect(iconSrcs).toContain("/icons/icon-192.png");
  expect(iconSrcs).toContain("/icons/icon-512.png");

  const swResp = await request.get("/sw.js");
  expect(swResp.status()).toBe(200);
  expect(await swResp.text()).toMatch(/pagar-static-v\d+/);

  // 2. Login
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // 3. Create an ARS refund in /expenses
  await page.getByRole("link", { name: /gastos/i }).first().click();
  await expect(page).toHaveURL(/\/expenses$/);

  await page.getByRole("button", { name: /nuevo gasto/i }).click();
  await page.getByRole("button", { name: /más opciones/i }).click();
  await page.getByLabel("Tipo de movimiento", { exact: true }).selectOption("refund");
  await page.getByLabel("Concepto", { exact: true }).fill("Reintegro E2E");
  await page.getByLabel("Monto (ARS)").fill("15000");
  await page.getByRole("button", { name: /guardar gasto/i }).click();

  await expect(page.getByText("Reintegro E2E", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Reintegro", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("- $ 15.000,00").first()).toBeVisible();

  // 4. Create card + 2 USD credit card expenses, confirm 1st individually & close statement
  await page.getByRole("link", { name: /tarjetas/i }).first().click();
  await expect(page).toHaveURL(/\/cards$/);
  await page.getByLabel("Nombre", { exact: true }).fill("Visa Mixta E2E");
  await page.getByRole("button", { name: /agregar tarjeta/i }).click();
  await expect(page.getByText(/Visa Mixta E2E.*agregada/i)).toBeVisible();

  await page.getByRole("link", { name: /gastos/i }).first().click();
  for (const [concept, amount] of [
    ["AWS Mixto E2E", "100"],
    ["OpenAI Mixto E2E", "50"],
  ] as const) {
    await page.getByRole("button", { name: /nuevo gasto/i }).click();
    await page.getByLabel("Concepto", { exact: true }).fill(concept);
    await page.getByRole("button", { name: /más opciones/i }).click();
    await page.getByLabel("Moneda", { exact: true }).selectOption("USD");
    await page.getByLabel("Monto (USD)").fill(amount);
    await page.getByRole("radio", { name: "Tarjeta de crédito" }).check();
    await page.getByLabel("Tarjeta", { exact: true }).selectOption({ label: "Visa Mixta E2E" });
    await page.getByLabel("Cotización manual sin impuestos (opcional)").fill("1000");
    await page.getByRole("button", { name: /guardar gasto/i }).click();
    await expect(page.getByText(concept, { exact: true }).first()).toBeVisible();
  }

  // Open statements tab, expand Visa Mixta E2E, confirm AWS individually at 1050 own_usd
  await page.getByRole("link", { name: /tarjetas/i }).first().click();
  await page.getByRole("tab", { name: "Resúmenes" }).click();
  const stmtCard = page.getByRole("article", { name: /Resumen Visa Mixta E2E/i }).first();
  await stmtCard.getByRole("button", { name: /ver consumos/i }).click();

  await stmtCard.getByLabel("Cotización individual AWS Mixto E2E").fill("1050");
  await stmtCard.getByLabel("Liquidación USD AWS Mixto E2E").selectOption("own_usd");
  await stmtCard
    .locator("div")
    .filter({ hasText: /^AWS Mixto E2E/ })
    .first()
    .locator("..")
    .locator("..")
    .getByRole("button", { name: "Confirmar USD" })
    .first()
    .click();
  await expect(page.getByText(/confirmado individualmente/i)).toBeVisible();
  await expect(stmtCard.getByText("1 USD pendientes")).toBeVisible();
});
