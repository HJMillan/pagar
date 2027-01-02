import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";
const TEMPORARY_PASSWORD = "Otra-clave-e2e-456";

async function login(page: Page, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function changePassword(page: Page, current: string, next: string): Promise<void> {
  await page.getByLabel("Contraseña actual").fill(current);
  await page.getByLabel(/^Contraseña nueva/).fill(next);
  await page.getByLabel(/^Repetí/).fill(next);
  await page.getByRole("button", { name: "Cambiar contraseña" }).click();
}

test("account: sessions, password, download and deletion", async ({ page, browser }) => {
  const phone = await browser.newPage();
  await login(phone, ADMIN_PASSWORD);
  await login(page, ADMIN_PASSWORD);
  await page.goto("/settings");
  await page.getByRole("tab", { name: "Cuenta" }).click();

  // Changing the password closes the other device and keeps this one
  await expect(page.getByText("Esta sesión")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Cerrar sesión de/ }).first()).toBeVisible();
  await changePassword(page, "equivocada", TEMPORARY_PASSWORD);
  await expect(page.getByText("La contraseña actual no es correcta.")).toBeVisible();
  await changePassword(page, ADMIN_PASSWORD, TEMPORARY_PASSWORD);
  await expect(page.getByText(/^Contraseña cambiada/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Cerrar sesión de/ })).toHaveCount(0);
  const csrf = (await phone.context().cookies()).find(({ name }) => name === "csrf_token")!.value;
  const renewed = await phone.request.post("/api/v1/auth/refresh", {
    headers: { "X-CSRF-Token": csrf, Origin: new URL(page.url()).origin },
  });
  expect(renewed.status()).toBe(401);
  await phone.close();

  // The rest of the suite signs in with the usual one
  await changePassword(page, TEMPORARY_PASSWORD, ADMIN_PASSWORD);
  await expect(page.getByLabel("Contraseña actual")).toHaveValue("");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar mis datos" }).click();
  const data = JSON.parse(readFileSync(await (await download).path(), "utf-8"));
  expect(data.users).toHaveLength(1);
  expect(JSON.stringify(data)).not.toContain("password");

  // The only administrator cannot leave the app without one
  await page.getByLabel(/^Tu contraseña/).fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Eliminar mi cuenta" }).click();
  await page.getByRole("button", { name: "Eliminar todo" }).click();
  await expect(page.getByText(/única persona administradora/)).toBeVisible();
});
