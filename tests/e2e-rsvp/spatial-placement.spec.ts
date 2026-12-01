import { expect, test, type Page, type Route } from "@playwright/test";
import { recentDates } from "../../lib/analytics/reporting/filters";
import { heatContours } from "../../lib/analytics/spatial/visualization";
import { feet, type Placement, type Point } from "../../lib/beach";
import { beachScene } from "../../lib/beach-art";

const fixture = "http://127.0.0.1:54326";
const scenePath = "/admin/analytics/spatial";

async function signIn(page: Page) {
  await page.goto("/#presenca");
  await page.getByRole("button", { name: "Continuar com Google" }).click();
  await expect(page.getByRole("button", { name: "Salvar minha resposta" })).toBeVisible();
}

async function confirmAndConsent(page: Page) {
  await page.getByText("Privacidade e métricas", { exact: true }).click();
  await page.getByRole("button", { name: "Permitir métricas", exact: true }).click();
  await page.getByRole("button", { name: "Salvar minha resposta" }).click();
  await page.getByRole("link", { name: "Escolher meu lugar na praia!" }).click();
}

async function place(page: Page, point: Point, move = false) {
  await page.getByRole("button", { name: move ? "Editar meu lugar" : "Escolher figurinha" }).click();
  if (!move) await page.getByRole("button", { name: "Siri do saque", exact: true }).click();
  await page.getByRole("button", { name: "Usar esta figurinha" }).click();
  const camera = page.locator(".beach-camera");
  const zoom = page.getByRole("button", { name: "Aumentar zoom" });
  if (move && await zoom.isEnabled()) await zoom.click();
  await camera.scrollIntoViewIfNeeded();
  const click = await camera.evaluate((el, { x, y }) => {
    const stage = el.querySelector<HTMLElement>(".beach-stage")!;
    el.scrollTo(x * stage.offsetWidth - el.clientWidth / 2, y * stage.offsetHeight - el.clientHeight / 2);
    let rect = stage.getBoundingClientRect();
    const pointerY = rect.top + rect.height * y;
    if (pointerY < 80 || pointerY > innerHeight - 30) {
      window.scrollBy({ top: pointerY - innerHeight / 2, behavior: "instant" });
      rect = stage.getBoundingClientRect();
    }
    const pointer = { x: rect.left + rect.width * x, y: rect.top + rect.height * y };
    const hit = document.elementFromPoint(pointer.x, pointer.y);
    return { ...pointer, hitsStage: hit?.closest(".beach-stage") === stage && !hit?.closest("button") };
  }, point);
  expect(click.hitsStage, `Click at normalized position (${point.x}, ${point.y}) must land on the scene`).toBe(true);
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    await page.touchscreen.tap(click.x, click.y);
  } else {
    await page.mouse.click(click.x, click.y);
  }
  await page.getByRole("button", { name: "Guardar lugar" }).click();
  await expect(page.locator(".beach-feedback")).toHaveText("Lugar guardado!");
}

test("consented saves become exact heatmap cells after refresh and moves preserve historical placement cells", async ({ page, context, browser, request, isMobile, baseURL }) => {
  test.setTimeout(75_000);
  expect((await request.post(`${fixture}/__reset`)).ok()).toBe(true);
  const settings = { baseURL, viewport: page.viewportSize()!, hasTouch: isMobile, isMobile, reducedMotion: "reduce" as const };
  const mariaContext = await browser.newContext(settings);
  const elisaContext = await browser.newContext(settings);
  const maria = await mariaContext.newPage();
  const elisa = await elisaContext.newPage();
  const organizerGuest = await context.newPage();
  for (const tab of [page, maria, elisa, organizerGuest]) {
    await tab.emulateMedia({ reducedMotion: "reduce" });
    await tab.route("**/api/weather", route => route.fulfill({ status: 503, json: { weather: null } }));
  }
  const { from, to } = recentDates(2);
  const url = `${scenePath}?de=${from}&ate=${to}&figurinha=siri`;
  const map = page.getByRole("region", { name: "Mapa da praia" });
  const scene = map.getByRole("group", { name: "Cenário de Copacabana" });
  const refresh = page.getByRole("button", { name: "Atualizar dados" });
  const timestamp = page.getByRole("status").locator("time[datetime]");
  const activity = async (name: string) => {
    const dbEvents: { name: string; visitor_id: string; properties: Point & { placementId: string } }[] =
      await (await request.get(`${fixture}/__analytics`)).json();
    return dbEvents.filter((event) => event.name === name);
  };

  try {
    await signIn(maria);
    await confirmAndConsent(maria);
    const click = { x: .525, y: .652 };
    await place(maria, click);
    await expect.poll(() => activity("sticker_placed")).toHaveLength(1);
    const [recorded] = await activity("sticker_placed");
    const { placements } = await (await request.get(`${fixture}/__state`)).json() as { placements: Record<string, Placement> };
    const saved = feet(placements["guest-test-maria"]);
    expect(saved.x).toBeCloseTo(click.x, 2);
    expect(saved.y).toBeCloseTo(click.y, 2);
    expect(recorded.properties.x).toBeCloseTo(saved.x, 4);
    expect(recorded.properties.y).toBeCloseTo(saved.y, 4);

    expect((await request.post(`${fixture}/__control`, { data: { nextOrganizer: true } })).ok()).toBe(true);
    await signIn(page);
    await page.goto(url);
    await expect(page.getByText(/São necessários pelo menos três visitantes/)).toBeVisible();
    await expect(scene.locator("path")).toHaveCount(0);
    await expect(timestamp).toBeVisible();
    const earlier = await timestamp.getAttribute("datetime");

    expect((await request.post(`${fixture}/__control`, { data: { nextGuest: true } })).ok()).toBe(true);
    await signIn(elisa);
    await confirmAndConsent(elisa);
    await place(elisa, { x: .516, y: .643 });
    await organizerGuest.goto("/#presenca");
    await confirmAndConsent(organizerGuest);
    await place(organizerGuest, { x: .535, y: .663 });
    await expect.poll(() => activity("sticker_placed")).toHaveLength(3);
    const placementsInAnalytics = await activity("sticker_placed");
    expect(new Set(placementsInAnalytics.map(({ visitor_id }) => visitor_id)).size).toBe(3);
    await expect(scene.locator("path")).toHaveCount(0);

    let refreshRequest: Route | undefined;
    const isRefresh = (url: URL) => url.pathname === scenePath;
    await page.route(isRefresh, (route) => { refreshRequest = route; });
    await refresh.click();
    await expect(page.getByRole("status").filter({ hasText: "Consultando novos dados" })).toContainText("Resultado anterior");
    await expect(timestamp).toHaveAttribute("datetime", earlier!);
    await expect.poll(() => Boolean(refreshRequest)).toBe(true);
    await refreshRequest!.continue();
    await page.unroute(isRefresh);
    await expect(timestamp).not.toHaveAttribute("datetime", earlier!);
    const originalCell = { col: 12, row: 10, total: 3, layer: "sticker_placed" } as const;
    const expectedHeat = heatContours([originalCell], { columns: 24, rows: 16 }, beachScene, 62);
    await expect(scene.locator("path")).toHaveCount(expectedHeat.length);
    expect(await scene.locator("path").evaluateAll(paths => paths.map(path => path.getAttribute("d"))))
      .toEqual(expectedHeat.map(({ path }) => path));

    await map.getByRole("button", { name: "Pontos", exact: true }).click();
    const originalDot = scene.getByLabel("Célula 13 × 11 · 3 posições");
    await expect(originalDot).toHaveAttribute("cx", "800");
    await expect(originalDot).toHaveAttribute("cy", "672");

    const edge = { x: .98, y: .985 };
    for (const guest of [maria, elisa, organizerGuest]) await place(guest, edge, true);
    await expect.poll(() => activity("sticker_repositioned")).toHaveLength(3);
    for (const { properties } of await activity("sticker_repositioned")) {
      expect(properties.x).toBe(.955);
      expect(properties.y).toBeCloseTo(.976, 2);
      expect(placementsInAnalytics.map(({ properties }) => properties.placementId)).toContain(properties.placementId);
    }
    expect(await activity("sticker_placed")).toHaveLength(3);
    await refresh.click();
    await expect(originalDot).toBeVisible();
    await map.getByLabel("Camada").selectOption("latest");
    const edgeDot = scene.getByLabel("Célula 23 × 16 · 3 posições");
    await expect(edgeDot).toHaveAttribute("cx", "1440");
    await expect(edgeDot).toHaveAttribute("cy", "992");
    await expect(originalDot).toHaveCount(0);

    await page.reload();
    await map.getByRole("button", { name: "Pontos", exact: true }).click();
    await expect(originalDot).toBeVisible();
    await page.getByRole("combobox", { name: "Interação", exact: true }).selectOption("sticker_repositioned");
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(edgeDot).toBeVisible();
    await expect(originalDot).toHaveCount(0);
    await page.getByRole("combobox", { name: "Interação", exact: true }).selectOption("sticker_removed");
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(map.getByText(/Seleções e remoções não registram uma posição/)).toBeVisible();
    await expect(scene.locator("circle")).toHaveCount(0);
  } finally {
    await Promise.all([mariaContext.close(), elisaContext.close()]);
  }
});
