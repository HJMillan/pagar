import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "e2e-admin@pag.ar";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || "E2eAdminPass123!";

test("SEO/GEO metadata, brand assets, FAQ disclosure, and responsive AppShell navigation", async ({
  page,
  request,
}) => {
  // 1. Verify static brand, SEO & GEO assets + strict CSP header are served
  const homeResp = await request.get("/");
  expect(homeResp.status()).toBe(200);
  const cspHeader = homeResp.headers()["content-security-policy"] ?? "";
  expect(cspHeader).toContain("default-src 'self'");
  expect(cspHeader).toContain("script-src 'self'");
  expect(cspHeader).not.toContain("script-src 'self' 'unsafe-inline'");
  expect(cspHeader).not.toContain("fonts.g");

  for (const assetPath of ["/theme-init.js", "/favicon.ico", "/favicon.svg", "/og-image.png"]) {
    const resp = await request.get(assetPath);
    expect(resp.status(), assetPath).toBe(200);
  }

  const cspViolations: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && msg.text().toLowerCase().includes("content security policy")) {
      cspViolations.push(msg.text());
    }
  });

  // Fonts are served by the app: opening it must not contact any other site
  const externalRequests: string[] = [];
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.protocol.startsWith("http") && url.host !== new URL(homeResp.url()).host) {
      externalRequests.push(req.url());
    }
  });
  await page.goto("/");
  for (const family of ["Inter", "Bricolage Grotesque", "Spline Sans Mono"]) {
    await expect
      .poll(
        () =>
          page.evaluate(
            (name) =>
              [...document.fonts].some(
                (font) => font.family.replaceAll('"', "") === name && font.status === "loaded",
              ),
            family,
          ),
        { message: family },
      )
      .toBe(true);
  }
  expect(externalRequests).toEqual([]);

  const robotsResp = await request.get("/robots.txt");
  expect(robotsResp.status()).toBe(200);
  const robotsText = await robotsResp.text();
  expect(robotsText).toContain("Disallow: /dashboard");
  expect(robotsText).toContain("Sitemap:");

  const sitemapResp = await request.get("/sitemap.xml");
  expect(sitemapResp.status()).toBe(200);
  expect(await sitemapResp.text()).toContain("<urlset");

  const llmsResp = await request.get("/llms.txt");
  expect(llmsResp.status()).toBe(200);
  const llmsText = await llmsResp.text();
  expect(llmsText).toContain("# pag.ar");
  expect(llmsText).toContain("RG 5617");

  // 2. Verify Home SEO/OG/Twitter/JSON-LD + visible FAQ disclosure
  await page.goto("/");
  await expect(page).toHaveTitle(/pag\.ar/i);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /Banco Nación/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /^https?:\/\//);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    /\/og-image\.png$/,
  );
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    "content",
    "summary_large_image",
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");

  const jsonLdText = await page.locator('script[type="application/ld+json"]').textContent();
  expect(jsonLdText).toContain("SoftwareApplication");
  expect(jsonLdText).toContain("FAQPage");

  const faqTrigger = page.getByRole("button", {
    name: "¿Puedo cargar planes de cuotas que ya están en curso?",
  });
  await faqTrigger.scrollIntoViewIfNeeded();
  await faqTrigger.click();
  await expect(faqTrigger).toHaveAttribute("aria-expanded", "true");

  // 3. Login & verify private route metadata + desktop collapsible sidebar
  await page.goto("/login");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Contraseña").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await expect(page).toHaveTitle("Dashboard · pag.ar");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");

  const collapseBtn = page.getByRole("button", { name: "Contraer barra lateral" });
  await expect(collapseBtn).toBeVisible();
  await collapseBtn.click();
  await expect(page.getByRole("button", { name: "Expandir barra lateral" })).toBeVisible();

  await page.getByRole("link", { name: "Gastos", exact: true }).first().click();
  await expect(page).toHaveURL(/\/expenses$/);
  await expect(page).toHaveTitle("Gastos · pag.ar");

  // 4. Mobile viewport: bottom bar + native <dialog> drawer navigation
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("navigation", { name: "Acceso rápido" })).toBeVisible();

  await page.getByRole("button", { name: "Abrir menú" }).click();
  const drawer = page.locator("dialog#mobile-nav-drawer");
  await expect(drawer).toBeVisible();

  await drawer.getByRole("link", { name: "Ajustes" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(drawer).not.toBeVisible();
  await expect(page).toHaveTitle("Ajustes · pag.ar");

  // 5. From any screen of the phone, one tap opens an empty expense ready to type the amount
  await page.getByRole("link", { name: "Nuevo gasto" }).click();
  await expect(page).toHaveURL(/\/expenses$/);
  await expect(page.getByLabel("Monto (ARS)")).toBeFocused();
  expect(cspViolations).toEqual([]);
});
