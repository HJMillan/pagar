import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";

test("suggestion, statement of a purchase, price change, what is left and CSV round trip", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  const csrf = (await page.context().cookies()).find(({ name }) => name === "csrf_token")!.value;
  const post = async (path: string, data: object) => {
    const response = await page.request.post(`/api/v1${path}`, {
      data,
      headers: { "X-CSRF-Token": csrf, Origin: new URL(page.url()).origin },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(new Date());

  await post("/incomes", {
    concept: "Sueldo E2E",
    source_type: "salary",
    amount: "900000",
    currency: "ARS",
    income_date: today,
  });
  const card = await post("/cards", { name: "Visa Diaria", closing_day: 20, due_day: 5 });
  const [category] = await (await page.request.get("/api/v1/categories")).json();
  await post("/expenses", {
    concept: "Nafta E2E",
    amount: "50000",
    currency: "ARS",
    payment_method: "credit_card",
    card_id: card.id,
    category_id: category.id,
    expense_date: today,
  });
  const rule = await post("/recurring-expenses", {
    concept: "Streaming E2E",
    kind: "subscription",
    amount: "8000",
    payment_method: "debit",
    start_date: "2026-11-10",
  });
  await post(`/recurring-expenses/${rule.id}/generate`, {});
  await post(`/recurring-expenses/${rule.id}/generate`, { amount: "10000" });

  // Typing a concept used before brings its category, payment and card
  await page.goto("/expenses?new=1");
  await page.getByLabel("Monto (ARS)").fill("60000");
  await page.getByLabel("Concepto", { exact: true }).fill("nafta e2e");
  await expect(page.getByText(/Como en tu último «nafta e2e»/)).toBeVisible();
  await expect(page.getByLabel("Categoría", { exact: true })).toHaveValue(category.id);
  await expect(page.getByText(/Entra en el resumen de .+ y vence el \d\d\/\d\d\/\d{4}\./)).toBeVisible();
  await page.getByRole("button", { name: /guardar gasto/i }).click();
  await expect(page.getByText("nafta e2e", { exact: true })).toBeVisible();

  // What the app exports can be imported again
  await page.getByLabel("Buscar por concepto").fill("nafta e2e");
  await expect(page.getByText(/^2 gastos encontrados/)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Más acciones" }).click();
  await page.getByRole("menuitem", { name: "Exportar CSV" }).click();
  const path = await (await download).path();
  await page.getByRole("button", { name: "Más acciones" }).click();
  await page.getByRole("menuitem", { name: "Importar CSV" }).click();
  await page.getByLabel("Archivo CSV").setInputFiles(path);
  await page.getByRole("button", { name: /importar archivo/i }).click();
  await expect(page.getByText(/Se importaron 2 gastos \(\$\s110\.000,00\)/)).toBeVisible();
  await expect(page.getByText(/^4 gastos encontrados/)).toBeVisible();

  await page.goto("/due-dates");
  await page.getByRole("tab", { name: /recurrentes/i }).click();
  await expect(page.getByText(/^Aumentó 25,00%: antes \$\s8\.000,00/)).toBeVisible();

  await page.goto("/dashboard");
  await expect(page.getByText("Te queda este mes")).toBeVisible();
  await expect(page.getByText("Ingresos del mes")).toBeVisible();
});
