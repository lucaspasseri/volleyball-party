import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

const mock = "http://127.0.0.1:54326";
const sampleReport = "/admin/analytics?de=2026-11-11&ate=2026-11-12";
const control = (request: APIRequestContext, values: Record<string, boolean>) =>
  request.post(`${mock}/__control`, { data: values });

async function login(page: Page) {
  await page.goto("/#presenca");
  await page.getByRole("button", { name: "Continuar com Google" }).click();
  await expect(page.getByLabel("Nome", { exact: false }).first()).toBeVisible();
  await expect(page).toHaveURL(/\/#presenca$/);
}

test.beforeEach(async ({ page, request }) => {
  expect((await request.post(`${mock}/__reset`)).ok()).toBe(true);
  expect((await control(request, { analyticsReportSample: true })).ok()).toBe(true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/weather", (route) => route.fulfill({ status: 503, json: { weather: null } }));
});

test("only a live organizer session receives aggregate data", async ({ page, context, request }) => {
  const healthPath = "/api/analytics/health";
  const anonymous = await page.request.get(healthPath);
  expect(anonymous.status()).toBe(401);
  expect(await anonymous.json()).toEqual({ error: "unauthorized" });
  const response = await page.goto(sampleReport);
  expect(await response?.headerValue("cache-control")).toContain("no-store");
  await expect(page.getByText(/Acesso restrito ao organizador/)).toBeVisible();
  await expect(page.getByText("Entre com sua conta Google pelo convite.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Visão geral" })).toHaveCount(0);
  expect(await response?.text()).not.toContain("RSVPs rastreados");

  await login(page);
  const forbidden = await page.request.get(healthPath);
  expect(forbidden.status()).toBe(403);
  expect(await forbidden.json()).toEqual({ error: "forbidden" });
  await page.goto(sampleReport);
  await expect(page.getByText(/Acesso restrito ao organizador/)).toBeVisible();
  await expect(page.getByText(/Sua conta Google está conectada/)).toBeVisible();
  await expect(page.getByText("Entre com sua conta Google pelo convite.")).toHaveCount(0);
  const invalid = await page.request.get("/admin/analytics?de=invalida", { headers: { RSC: "1" } });
  expect(await invalid.text()).not.toContain("Período do relatório");

  await context.clearCookies();
  expect((await control(request, { nextOrganizer: true })).ok()).toBe(true);
  await login(page);
  await page.goto("/organizador");
  await expect(page.getByRole("link", { name: "Análise do convite" })).toHaveAttribute("href", "/admin/analytics");
  const probe = await page.request.get(healthPath);
  expect(probe.status()).toBe(200);
  expect(probe.headers()["cache-control"]).toBe("private, no-store");
  expect(probe.headers()["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  expect(await probe.json()).toMatchObject({
    database: "reachable", reporting: "ready", ingestion: "configured",
    rsvpAttributionConfigured: true, lastPersistedAt: expect.any(String),
  });
  const allowed = await page.goto(sampleReport);
  await expect(page.getByRole("heading", { name: "Visão geral" })).toBeVisible();
  const html = await allowed?.text();
  expect(html).not.toContain("Synthetic One");
  expect(html).not.toContain("20000000-0000-4000");
  expect(html).not.toContain("placementId");

  expect((await control(request, { revokeSessions: true })).ok()).toBe(true);
  await page.reload();
  await expect(page.getByText(/Acesso restrito ao organizador/)).toBeVisible();
  await expect(page.getByText("Respostas salvas", { exact: true })).toHaveCount(0);
});

test("renders the report, filters and keyboard-accessible chart across viewports", async ({ page, request }, testInfo) => {
  expect((await control(request, { nextOrganizer: true })).ok()).toBe(true);
  await login(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto(sampleReport);
  const overview = page.getByRole("region", { name: "Visão geral" });
  await expect(overview.getByText("80%", { exact: true })).toBeVisible();
  await expect(overview.getByText("15 s", { exact: true })).toBeVisible();
  await expect(overview.locator("dt").filter({ hasText: "RSVPs rastreados" }).locator("..").locator("dd").first()).toHaveText("4");
  await expect(overview.locator("dt").filter({ hasText: "Respostas salvas" }).locator("..").locator("dd").first()).toHaveText("2");
  await expect(page.getByRole("region", { name: "Lista de confirmações" }).getByText("100% · 3/3")).toBeVisible();
  await expect(page.getByRole("region", { name: "Praia de figurinhas" }).getByText("Paredão", { exact: true })).toBeVisible();
  await expect(page.getByRole("row", { name: /Presença.*4.*2.*1 \/ 2.*50%/ })).toBeVisible();
  await expect(page.getByRole("img", { name: "Visualizações da página ao longo do tempo" })).toBeVisible();

  await page.getByLabel("Série ou tipo de evento").selectOption("rsvp_completed");
  const chart = page.getByRole("img", { name: "RSVPs rastreados ao longo do tempo" });
  await expect(chart).toBeVisible();
  if (testInfo.project.name === "mobile") await chart.tap();
  else await chart.hover();
  await expect(page.getByText(/de novembro de 2026/, { exact: false }).filter({ visible: true }).first()).toBeVisible();
  const slider = page.getByRole("slider", { name: "Explorar intervalos" });
  await slider.focus();
  await slider.press("End");
  await expect(slider).toHaveAttribute("aria-valuetext", "12 de novembro de 2026, 2");
  await page.getByText("Ver dados em tabela", { exact: true }).click();
  const seriesTable = page.getByRole("region", { name: "Dados por intervalo" }).getByRole("table");
  await expect(seriesTable.getByRole("row")).toHaveCount(3);
  await expect(seriesTable.getByRole("columnheader", { name: "RSVPs rastreados" })).toBeVisible();

  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 320, height: 760 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const panel = page.getByRole("region", { name: "Atividade ao longo do tempo" });
  const box = await panel.boundingBox();
  expect(box?.width).toBeLessThan(await page.evaluate(() => innerWidth));
  const navigationTable = page.getByRole("region", { name: "Navegação por destino" });
  await expect.poll(() => navigationTable.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  await page.getByText("Ver dados em tabela", { exact: true }).click();
  await page.getByLabel("Série ou tipo de evento").selectOption("page_viewed");
  await page.screenshot({
    path: testInfo.outputPath("analytics-dashboard.png"), fullPage: true, style: "nextjs-portal { display: none }",
  });

  await page.getByLabel("Agrupar por").selectOption("hour");
  await page.getByLabel("Seção visitada").selectOption("presenca");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page).toHaveURL(/intervalo=hour&secao=presenca/);
  await expect(overview.getByText("1 de 2 navegadores com atividade no convite.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Agrupar por")).toHaveValue("hour");
  await expect(page.getByLabel("Seção visitada")).toHaveValue("presenca");
  await page.getByText("Ver dados em tabela", { exact: true }).click();
  await expect(seriesTable.getByRole("row")).toHaveCount(49);
  await expect(seriesTable.getByRole("row").nth(2)).toContainText("0");

  await page.getByLabel("Seção visitada").selectOption("como");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page.getByRole("heading", { name: "Nenhum evento rastreado neste recorte" })).toBeVisible();
  await expect(overview.locator("dt").filter({ hasText: "Respostas salvas" }).locator("..").locator("dd").first()).toHaveText("2");
  await page.goto("/admin/analytics?de=2026-11-11&ate=2026-11-30&intervalo=hour");
  await expect(page.getByRole("region", { name: "Filtros do relatório" }).getByRole("alert")).toContainText("até 7 dias");
  expect(errors).toEqual([]);
});
