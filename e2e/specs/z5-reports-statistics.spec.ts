import { statSync } from "node:fs";

import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";

test("v1.5 advanced statistics and CSV/Excel/PDF report downloads", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole("link", { name: /estadísticas/i }).first().click();
  await expect(page).toHaveURL(/\/statistics$/);

  await expect(page.getByText("Promedio diario", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Comparación interanual" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Detección de aumentos inusuales" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Informes y exportación" })).toBeVisible();

  await page.getByLabel("Período del informe mensual").fill("2026-12");

  // CSV download
  const [csvDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /exportar csv filtrado/i }).click(),
  ]);
  expect(csvDownload.suggestedFilename()).toMatch(/\.csv$/);
  const csvPath = await csvDownload.path();
  expect(csvPath).toBeTruthy();
  expect(statSync(csvPath!).size).toBeGreaterThan(0);

  // Excel (.xlsx) download
  const [xlsxDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /descargar excel/i }).click(),
  ]);
  expect(xlsxDownload.suggestedFilename()).toMatch(/\.xlsx$/);
  const xlsxPath = await xlsxDownload.path();
  expect(xlsxPath).toBeTruthy();
  expect(statSync(xlsxPath!).size).toBeGreaterThan(0);

  // PDF download
  const [pdfDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /descargar pdf/i }).click(),
  ]);
  expect(pdfDownload.suggestedFilename()).toMatch(/\.pdf$/);
  const pdfPath = await pdfDownload.path();
  expect(pdfPath).toBeTruthy();
  expect(statSync(pdfPath!).size).toBeGreaterThan(0);
});
