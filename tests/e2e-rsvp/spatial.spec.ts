import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const fixture = "http://127.0.0.1:54326";
const sample = "/admin/analytics/spatial?de=2026-11-11&ate=2026-11-16";
const control = (request: APIRequestContext, data: Record<string, boolean>) =>
  request.post(`${fixture}/__control`, { data });

async function login(page: Page) {
  await page.goto("/#presenca");
  await page.getByRole("button", { name: "Continuar com Google" }).click();
  await expect(page.getByRole("textbox", { name: "Nome", exact: true })).toBeVisible();
}

test.beforeEach(async ({ page, request }) => {
  expect((await request.post(`${fixture}/__reset`)).ok()).toBe(true);
  expect((await control(request, { analyticsSpatialSample: true })).ok()).toBe(true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/weather", (route) => route.fulfill({ status: 503, json: { weather: null } }));
});

test("the spatial report requires a live organizer, including direct requests", async ({ page, request, context }) => {
  const anonymous = await page.goto(sample);
  expect(await anonymous?.headerValue("cache-control")).toContain("no-store");
  await expect(page.getByText(/Acesso restrito ao organizador/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mapa da praia" })).toHaveCount(0);
  await login(page);
  const guest = await page.goto(sample);
  await expect(page.getByText(/Sua conta Google está conectada/)).toBeVisible();
  expect(await guest?.text()).not.toContain("Coolers e bebidas");
  const invalid = await page.request.get("/admin/analytics/spatial?cena=invalid", { headers: { RSC: "1" } });
  expect(await invalid.text()).not.toContain("Filtros da praia");

  await context.clearCookies();
  expect((await control(request, { nextOrganizer: true })).ok()).toBe(true);
  await login(page);
  await page.goto("/admin/analytics");
  await expect(page.getByRole("link", { name: "Análise espacial da praia" })).toBeVisible();
  const organizer = await page.goto(sample);
  await expect(page.getByRole("heading", { name: "Mapa da praia" })).toBeVisible();
  expect(await organizer?.text()).not.toMatch(/visitorId|sessionId|placementId|92000000|93000000|94000000/);

  expect((await control(request, { revokeSessions: true })).ok()).toBe(true);
  await page.reload();
  await expect(page.getByText(/Acesso restrito ao organizador/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mapa da praia" })).toHaveCount(0);
});

test("a failed spatial query shows a retry and recovers the same filtered report", async ({ page, request }) => {
  expect((await control(request, { nextOrganizer: true })).ok()).toBe(true);
  await login(page);
  expect((await control(request, { failSpatialReport: true })).ok()).toBe(true);
  await page.goto(sample);
  await expect(page.getByRole("alert").filter({ hasText: "O relatório está indisponível." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mapa da praia" })).toHaveCount(0);
  expect((await control(request, { failSpatialReport: false })).ok()).toBe(true);
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.getByRole("heading", { name: "Mapa da praia" })).toBeVisible();
  await expect(page.getByLabel("De", { exact: true })).toHaveValue("2026-11-11");
  await expect(page.getByRole("button", { name: "Atualizar dados" })).toBeVisible();
});

test("explores heat, cells, zones, transitions and filters across viewports", async ({ page, request }, testInfo) => {
  expect((await control(request, { nextOrganizer: true })).ok()).toBe(true);
  await login(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(sample);

  const breadcrumbs = page.getByRole("navigation", { name: "Relatórios do convite" });
  await expect(breadcrumbs.getByRole("link", { name: "Análise do convite" })).toHaveAttribute("href", "/admin/analytics");
  await expect(breadcrumbs.getByRole("link", { name: "Comportamento no convite" })).toHaveAttribute("href", "/admin/analytics/behavioral");
  const alignment = () => breadcrumbs.evaluate((nav) => {
    const center = (element: Element) => {
      const { top, height } = element.getBoundingClientRect();
      return top + height / 2;
    };
    const centers = Array.from(nav.querySelectorAll("a span, svg, li > span")).map(center);
    return { difference: Math.max(...centers) - Math.min(...centers), fits: nav.scrollWidth <= nav.clientWidth };
  });
  expect((await alignment()).difference).toBeLessThan(1);
  const heading = await page.getByRole("heading", { name: "Análise espacial da praia" }).boundingBox();
  const viewport = page.viewportSize()!;
  await page.screenshot({
    path: testInfo.outputPath("breadcrumbs.png"),
    clip: { x: 0, y: 0, width: viewport.width, height: Math.ceil(heading!.y + heading!.height + 60) },
    style: "nextjs-portal { display: none }",
  });
  if (testInfo.project.name === "mobile") {
    await page.setViewportSize({ ...viewport, width: 320 });
    const narrow = await alignment();
    expect(narrow.difference).toBeLessThan(1);
    expect(narrow.fits).toBe(true);
    await page.setViewportSize(viewport);
  }

  const map = page.getByRole("region", { name: "Mapa da praia" });
  const scene = map.getByRole("group", { name: "Cenário de Copacabana" });
  const overview = page.getByRole("region", { name: "Visão geral da praia" });
  await expect(overview.locator("dt").filter({ hasText: "Participantes" }).locator("..").getByText("72", { exact: true })).toBeVisible();
  await expect(overview.getByText("Paredão", { exact: true })).toBeVisible();
  await expect(scene).toHaveAttribute("viewBox", "0 0 1536 1024");
  await expect(scene.locator("image")).toHaveAttribute("href", "/beach/copacabana.webp");
  const contours = scene.locator("path");
  await expect(contours.first()).toBeVisible();
  const initialPath = await contours.first().getAttribute("d");
  await page.screenshot({ path: testInfo.outputPath("spatial-heatmap.png"), fullPage: true, style: "nextjs-portal { display: none }" });
  await map.getByRole("slider", { name: "Suavização" }).press("End");
  await expect(contours.first()).not.toHaveAttribute("d", initialPath!);

  await map.getByRole("button", { name: "Pontos", exact: true }).click();
  await expect(scene.locator("circle")).toHaveCount(4);
  await scene.locator("circle").first().focus();
  await expect(map.locator("[aria-live=polite]")).toContainText("posições");
  await scene.locator("circle").first().press("ArrowRight");
  await expect(scene.locator("circle").nth(1)).toBeFocused();
  await map.getByLabel("Camada").selectOption("latest");
  await expect(map.getByText(/Último registro elegível/)).toBeVisible();
  await expect(scene.locator("circle")).toHaveCount(4);

  await map.getByRole("button", { name: "Movimentos", exact: true }).click();
  await expect(scene.locator("g[tabindex]")).toHaveCount(3);
  await expect(page.getByRole("row", { name: /Coolers e bebidas Gazebo 18/ })).toBeVisible();
  await scene.locator("g[tabindex]").first().focus();
  await expect(map.locator("[aria-live=polite]")).toContainText("→");

  await map.getByRole("button", { name: "Zonas", exact: true }).click();
  const zone = scene.getByRole("button", { name: /^Coolers e bebidas/ });
  await zone.focus();
  await expect(map.locator("[aria-live=polite]")).toContainText("18 colocações");
  await zone.press("Enter");
  await expect(page).toHaveURL(/zona=coolers/);
  await expect(zone).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Zona de destino")).toHaveValue("coolers");

  await page.getByRole("region", { name: "Popularidade das figurinhas" }).getByRole("link", { name: "Paredão", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Figurinha", exact: true })).toHaveValue("paredao");
  await expect(page.getByLabel("Zona de destino")).toHaveValue("coolers");
  await page.getByRole("combobox", { name: "Coleção", exact: true }).selectOption("personalized");
  await expect(page.getByRole("combobox", { name: "Figurinha", exact: true })).toHaveValue("");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page.getByText(/Não há dados suficientes/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Popularidade das figurinhas" })).toHaveCount(0);

  await page.getByRole("link", { name: "Limpar filtros" }).click();
  await expect(page).toHaveURL(/\/admin\/analytics\/spatial$/);
  await expect(page.getByLabel("Zona de destino")).toHaveValue("");
  await expect(page.getByRole("combobox", { name: "Coleção", exact: true })).toHaveValue("");
  await page.getByLabel("De", { exact: true }).fill("2026-11-11");
  await page.getByLabel("Até", { exact: true }).fill("2026-11-11");
  await page.getByRole("combobox", { name: "Interação", exact: true }).selectOption("sticker_repositioned");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(map.getByLabel("Camada")).toHaveValue("sticker_repositioned");
  await expect(overview.getByText("10", { exact: true }).first()).toBeVisible();

  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 320, height: 760 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const transitionTable = page.getByRole("region", { name: "Tabela de transições" });
  await expect.poll(() => transitionTable.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  const box = await scene.boundingBox();
  expect(box!.width / box!.height).toBeCloseTo(1.5, 2);
  expect(errors).toEqual([]);
});
