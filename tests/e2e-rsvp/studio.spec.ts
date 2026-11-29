import { readFile } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const fixture = "http://127.0.0.1:54326";
const studio = "/admin/analytics/data";
const start = "2026-11-11";
const end = "2026-11-12";
const query = (model = "daily") => `modelo=${model}&de=${start}&ate=${end}`;
const download = (model = "daily", format = "json") => `/api/analytics/export?${query(model)}&formato=${format}`;
const control = (request: APIRequestContext, data: Record<string, boolean>) =>
  request.post(`${fixture}/__control`, { data });

async function login(page: Page) {
  await page.goto("/#presenca");
  await page.getByRole("button", { name: "Continuar com Google" }).click();
  await expect(page.getByRole("textbox", { name: "Nome", exact: true })).toBeVisible();
}

test.beforeEach(async ({ page, request }) => {
  expect((await request.post(`${fixture}/__reset`)).ok()).toBe(true);
  expect((await control(request, { analyticsReportSample: true })).ok()).toBe(true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/weather", route => route.fulfill({ status: 503, json: { weather: null } }));
});

test("enforces organizer authorization on Data Studio and downloads", async ({ page, request, context }) => {
  const denied = await page.request.get(download());
  expect(denied.status()).toBe(401);
  expect(denied.headers()["cache-control"]).toContain("no-store");
  const response = await page.goto(`${studio}?${query()}`);
  expect(await response?.headerValue("cache-control")).toContain("no-store");
  await expect(page.getByText("Acesso restrito ao organizador.")).toBeVisible();
  await expect(page.getByLabel("Modelo")).toHaveCount(0);
  await login(page);
  expect((await page.request.get(download())).status()).toBe(403);
  await page.goto(studio);
  await expect(page.getByText("Acesso restrito ao organizador.")).toBeVisible();
  await context.clearCookies();
  expect((await control(request, { nextOrganizer: true })).ok()).toBe(true);
  await login(page);
  expect((await page.request.get(`${download()}&de=${end}`)).status()).toBe(400);
  expect((await page.request.get(`${download()}&secao=presenca`)).status()).toBe(400);
  expect((await control(request, { revokeSessions: true })).ok()).toBe(true);
  expect((await page.request.get(download())).status()).toBe(401);
});

test("inspects lineage and execution history, downloads, and regenerates report content", async ({ page, request }, testInfo) => {
  expect((await control(request, { nextOrganizer: true })).ok()).toBe(true);
  await login(page);
  await page.goto("/admin/analytics");
  await page.getByRole("link", { name: "Data Studio" }).click();
  await expect(page.getByRole("heading", { name: "Data Studio" })).toBeVisible();
  await expect(page.getByText("Atividade diária aguardando a primeira publicação.")).toBeVisible();
  expect((await page.request.get(download())).status()).toBe(409);

  expect((await control(request, { publishAnalytics: true })).ok()).toBe(true);
  await page.reload();
  await expect(page.getByText("Atividade diária atual. Reconciliação aprovada na publicação.")).toBeVisible();
  const history = page.getByRole("region", { name: "Histórico do pipeline" });
  await history.getByText("Publicado", { exact: true }).click();
  await expect(page.getByText("Eventos processados")).toBeVisible();
  if (testInfo.project.name === "desktop") {
    const graph = page.getByRole("group", { name: "Dependências entre conjuntos de dados" });
    await graph.getByRole("button", { name: "Fato de eventos", exact: true }).press("Enter");
    await expect(graph.getByRole("button", { name: "Fato de eventos", exact: true })).toHaveAttribute("aria-pressed", "true");
  } else {
    await page.getByLabel("Conjunto para inspecionar").selectOption("event-fact");
  }
  await expect(page.getByRole("heading", { name: "Fato de eventos" })).toBeVisible();
  if (process.env.CAPTURE_DOCS === "1" && testInfo.project.name === "desktop") {
    await page.getByRole("region", { name: "Catálogo e linhagem" }).screenshot({
      path: testInfo.outputPath("data-lineage.png"),
      scale: "css",
      style: "nextjs-portal { display: none }",
    });
  }

  await page.getByLabel("Data inicial").fill(start);
  await page.getByLabel("Data final").fill(end);
  await page.getByRole("button", { name: "Ver prévia" }).click();
  const preview = page.getByRole("region", { name: "Atividade diária", exact: true });
  await expect(preview.getByRole("row")).toHaveCount(3);
  const daily = await page.request.get(download());
  expect(daily.status()).toBe(200);
  expect(daily.headers()["cache-control"]).toBe("private, no-store");
  const exported = await daily.json();
  expect(exported.metadata).toMatchObject({
    target: "daily", rowCount: 2, from: start, to: end, snapshot: "published", timezone: "America/Sao_Paulo",
    schemaVersion: 2, event: { id: expect.any(String) }, metricVersion: "goal-6", publicationCheckpoint: expect.any(String),
    generatedAt: expect.any(String), observedAt: expect.any(String), contentSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(exported.tables[0].columns.slice(0, 5)).toEqual(["date", "events", "visitors", "sessions", "playground_interactors"]);
  expect(exported.tables[0].rows.map((row: unknown[]) => row[0])).toEqual([start, end]);
  expect(JSON.stringify(exported)).not.toMatch(/visitorId|sessionId|placementId|Synthetic One|message|private@example/);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Baixar CSV" }).click(),
  ]);
  expect(file.suggestedFilename()).toBe(`daily-${exported.metadata.event.id}-${start}-${end}.csv`);
  const csv = await readFile((await file.path())!, "utf8");
  expect(csv).toContain('\uFEFF"date","events","visitors","sessions","playground_interactors",');
  expect(csv.split("\r\n")).toHaveLength(4);
  const csvResponse = await page.request.get(download("daily", "csv"));
  const csvMetadata = JSON.parse(Buffer.from(csvResponse.headers()["x-analytics-metadata"], "base64url").toString("utf8"));
  expect(csvMetadata.contentSha256).toBe(exported.metadata.contentSha256);

  await page.getByLabel("Modelo").selectOption("lifecycle");
  await page.getByRole("button", { name: "Gerar relatório" }).click();
  await expect(page.getByRole("heading", { name: /Evolução do convite/ })).toBeVisible();
  await expect(page.getByText("80%", { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "Visualizações da página ao longo do tempo" })).toBeVisible();
  const live = await page.request.get(download("lifecycle"));
  const report = await live.json();
  expect(report.summary).toMatchObject({ converted_visitors: 4, eligible_visitors: 5, visitor_conversion_rate: 0.8 });
  expect(report.metadata.snapshot).toBe("live");
  expect(report.tables.find((table: { id: string }) => table.id === "comparison").rows).toEqual([
    ["first", start, start, 31, 2], ["last", end, end, 14, 2],
  ]);
  expect((await (await page.request.get(download("lifecycle"))).json()).metadata.contentSha256)
    .toBe(report.metadata.contentSha256);
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 320, height: 760 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("data-studio.png"), fullPage: true, style: "nextjs-portal { display: none }" });

  for (const model of ["engagement", "sections", "conversion", "funnel", "spatial", "cells"]) {
    const response = await page.request.get(download(model));
    expect(response.status(), await response.text()).toBe(200);
  }
  const empty = await page.request.get("/api/analytics/export?modelo=daily&de=2026-10-01&ate=2026-10-01");
  expect((await empty.json()).tables[0].rows).toEqual([]);
  expect((await control(request, { deleteAnalyticsDay: true })).ok()).toBe(true);
  const stale = await page.request.get(download());
  expect(stale.status()).toBe(409);
  expect(await stale.json()).toEqual({ error: "publication_pending" });
  await page.goto(`${studio}?${query()}`);
  await expect(page.getByText(/Ainda há dias sem publicação atual/)).toBeVisible();
  await page.getByRole("button", { name: "Baixar CSV" }).click();
  const exportPanel = page.getByRole("region", { name: "Exportações e relatórios" });
  await expect(exportPanel.getByRole("alert")).toContainText("A publicação ainda está pendente");
  await expect(page.getByRole("region", { name: "Atividade diária", exact: true })).toHaveCount(0);
});
