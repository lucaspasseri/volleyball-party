import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ANALYTICS_IDENTITY_KEY, ANALYTICS_PREFERENCE_COOKIE } from "../../lib/analytics/identity";
import { recentDates } from "../../lib/analytics/reporting/filters";
import { feet } from "../../lib/beach";

const fixture = "http://127.0.0.1:54326";
const endpoint = "/api/analytics/events";

async function events(request: APIRequestContext, name?: string) {
  const response = await request.get(`${fixture}/__analytics`);
  expect(response.ok()).toBe(true);
  const rows: {
    name: string;
    visitor_id: string;
    session_id: string;
    occurred_at: string;
    section: string | null;
    properties: unknown;
  }[] = await response.json();
  return name ? rows.filter(row => row.name === name) : rows;
}

async function preferences(page: Page) {
  await page.getByText("Privacidade e métricas", { exact: true }).click();
}

async function login(page: Page) {
  await page.getByRole("button", { name: "Continuar com Google" }).click();
  await expect(page.getByRole("button", { name: "Salvar minha resposta" })).toBeVisible();
}

const revealLabel = "Descubra quem já confirmou presença!";
const attendanceEndpoint = "**/api/attendance";

async function allowMetrics(page: Page) {
  await preferences(page);
  await page.getByRole("button", { name: "Permitir métricas", exact: true }).click();
}

async function visitFromMenu(page: Page, mobile: boolean, label: string) {
  if (mobile) await page.getByRole("button", { name: "Abrir menu" }).click();
  await page.getByRole("navigation", { name: mobile ? "Navegação móvel" : "Navegação principal" })
    .getByRole("link", { name: label, exact: true }).click();
}

test.beforeEach(async ({ page, request }) => {
  await request.post(`${fixture}/__reset`);
  await page.route("**/api/weather", route => route.fulfill({ status: 503, json: { weather: null } }));
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("browser requires opt-in, deduplicates submissions and respects withdrawal from another tab", async ({ page, context, request }) => {
  await page.goto("/?source=private#presenca");
  const identity = () => page.evaluate(key => localStorage.getItem(key), ANALYTICS_IDENTITY_KEY);
  await preferences(page);
  await expect(page.getByText("Métricas desativadas.")).toBeVisible();
  expect(await identity()).toBeNull();
  expect(await events(request)).toHaveLength(0);

  const pending = page.waitForResponse(response => response.url().endsWith(endpoint));
  await page.getByRole("button", { name: "Permitir métricas", exact: true }).click();
  const response = await pending;
  expect(response.status()).toBe(200);
  const batch = response.request().postDataJSON();
  const [view] = await events(request, "page_viewed");
  expect(view).toMatchObject({ page_path: "/", properties: {} });
  const headers = { origin: "http://localhost:3101", "x-event-id": (await response.request().allHeaders())["x-event-id"] };
  const replay = await page.request.post(endpoint, { data: batch, headers });
  expect(await replay.json()).toEqual({ inserted: 0, duplicates: batch.events.length });
  expect((await page.request.get(endpoint)).status()).toBe(405);
  await page.evaluate(() => { location.hash = "#expectativas"; });
  await expect(page).toHaveURL(/#expectativas$/);

  const second = await context.newPage();
  await second.route("**/api/weather", route => route.fulfill({ status: 503, json: { weather: null } }));
  await second.goto("/");
  await expect.poll(() => events(request, "page_viewed")).toHaveLength(2);
  expect((await events(request, "page_viewed")).every(row =>
    row.visitor_id === view.visitor_id && row.session_id === view.session_id)).toBe(true);

  await preferences(second);
  await second.getByRole("button", { name: "Não permitir métricas" }).click();
  await expect(second.getByText("Métricas desativadas.")).toBeVisible();
  await expect(page.getByText("Métricas desativadas.")).toBeVisible();
  expect(await identity()).toBeNull();
  expect((await page.request.post(endpoint, { data: batch, headers })).status()).toBe(403);
  await page.reload();
  expect(await identity()).toBeNull();
  expect(await events(request, "page_viewed")).toHaveLength(2);
  await second.close();
});

test("a lost response retries the same event IDs and keeps the invitation usable", async ({ page, request }) => {
  let sent: { events: { id: string; name: string }[] } | undefined;
  let counts: { committed: unknown; replay?: unknown; expected: number } | undefined;
  await page.route(`**${endpoint}`, async route => {
    const payload: NonNullable<typeof sent> = route.request().postDataJSON();
    if (!sent && payload.events.some(event => event.name === "page_viewed")) {
      sent = payload;
      const response = await route.fetch();
      counts = { committed: await response.json(), expected: payload.events.length };
      await route.fulfill({ status: 503, json: { error: "unavailable" } });
    } else if (counts && JSON.stringify(payload) === JSON.stringify(sent)) {
      const response = await route.fetch();
      counts.replay = await response.json();
      await route.fulfill({ response });
    } else {
      await route.continue();
    }
  });
  await page.goto("/");
  await allowMetrics(page);
  await expect(page.getByText("Métricas ativadas.")).toBeVisible();
  await expect.poll(() => counts?.replay).toEqual({ inserted: 0, duplicates: expect.any(Number) });
  expect(counts?.committed).toEqual({ inserted: counts?.expected, duplicates: 0 });
  expect(counts?.replay).toEqual({ inserted: 0, duplicates: counts?.expected });
  expect(await events(request, "page_viewed")).toHaveLength(1);
});

test("withdrawing consent drops a rate-limited batch before its retry", async ({ page, request }) => {
  await page.clock.install();
  const batches: string[] = [];
  await page.route(`**${endpoint}`, async route => {
    batches.push(route.request().postData() ?? "");
    await route.fulfill({ status: 429, headers: { "Retry-After": "3" }, json: { error: "rate_limit" } });
  });
  await page.goto("/");
  await allowMetrics(page);
  const limited = page.waitForResponse(response => response.url().endsWith(endpoint) && response.status() === 429);
  await page.clock.runFor(900);
  await limited;
  await page.getByRole("button", { name: "Não permitir métricas" }).click();
  await page.clock.runFor(10_000);
  expect(batches).toHaveLength(1);
  expect(await events(request)).toHaveLength(0);
});

test("visible activity is sampled and time in a hidden tab is excluded", async ({ page, request }) => {
  await page.clock.install();
  await page.goto("/");
  await page.bringToFront();
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
  await preferences(page);
  await page.getByRole("button", { name: "Permitir métricas", exact: true }).click();
  await expect.poll(() => events(request, "page_viewed")).toHaveLength(1);
  await page.clock.fastForward(15_000);
  // Let the batch timer fire without also advancing through its delivery timeout.
  await page.clock.runFor(1_000);
  await expect.poll(() => events(request, "session_activity")).toHaveLength(1);

  const hiddenAt = await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    return new Date().toISOString();
  });
  await page.clock.runFor(120_000);
  // A final visible sample may arrive asynchronously after the tab is hidden.
  expect((await events(request, "session_activity")).every(row => row.occurred_at <= hiddenAt)).toBe(true);

  const visibleAt = await page.evaluate(() => {
    const now = new Date().toISOString();
    Reflect.deleteProperty(document, "visibilityState");
    document.dispatchEvent(new Event("visibilitychange"));
    return now;
  });
  await page.clock.fastForward(15_000);
  await page.clock.runFor(1_000);
  await expect.poll(async () => (await events(request, "session_activity"))
    .filter(row => row.occurred_at > hiddenAt).map(row => row.occurred_at >= visibleAt)).toEqual([true]);
});

test("declining metrics preserves RSVP and only successful opted-in saves can create a conversion", async ({ page, context, request }) => {
  const analyticsRequests: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === endpoint) analyticsRequests.push(request.method());
  });
  await page.goto("/#presenca");
  await preferences(page);
  await page.getByRole("button", { name: "Não permitir métricas" }).click();
  expect(await context.cookies()).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: ANALYTICS_PREFERENCE_COOKIE, value: "deny" }),
  ]));
  await login(page);
  await page.getByRole("button", { name: "Salvar minha resposta" }).click();
  await expect(page.getByText("Seu lugar ao sol tá garantido!")).toBeVisible();
  expect(analyticsRequests).toHaveLength(0);
  expect(await page.evaluate(key => localStorage.getItem(key), ANALYTICS_IDENTITY_KEY)).toBeNull();
  expect(await events(request)).toHaveLength(0);

  await preferences(page);
  await page.getByRole("button", { name: "Permitir métricas", exact: true }).click();
  await expect.poll(() => events(request, "page_viewed")).toHaveLength(1);
  const [view] = await events(request, "page_viewed");
  const edit = async () => {
    await page.getByRole("button", { name: "Editar minha resposta" }).click();
    await page.getByRole("button", { name: "Salvar alterações" }).click();
  };
  await request.post(`${fixture}/__control`, { data: { failSave: true } });
  await edit();
  await expect(page.getByText("Não conseguimos salvar agora.", { exact: false })).toBeVisible();
  expect(await events(request, "rsvp_completed")).toHaveLength(0);

  await request.post(`${fixture}/__control`, { data: { failSave: false, failAnalytics: true } });
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.getByText("Seu lugar ao sol tá garantido!")).toBeVisible();
  expect(await events(request, "rsvp_completed")).toHaveLength(0);

  await request.post(`${fixture}/__control`, { data: { failAnalytics: false } });
  await edit();
  await expect.poll(() => events(request, "rsvp_completed")).toHaveLength(1);
  const [conversion] = await events(request, "rsvp_completed");
  expect(conversion).toMatchObject({
    visitor_id: view.visitor_id, session_id: view.session_id, section: "presenca", properties: {}, attendance_confirmed: true,
  });
  await edit();
  await expect(page.getByText("Seu lugar ao sol tá garantido!")).toBeVisible();
  expect(await events(request, "rsvp_completed")).toEqual([conversion]);
  expect(await events(request, "page_viewed")).toHaveLength(1);
});

test("guest details load on demand and expose only public names through a keyboard-accessible reveal", async ({ page, request }, info) => {
  await request.post(`${fixture}/__control`, { data: { populateAttendance: true } });
  const loads: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/attendance") loads.push(request.method());
  });
  const documentResponse = await page.goto("/#presenca");
  expect(await documentResponse!.text()).not.toMatch(/Aurora|Segredo/);
  await allowMetrics(page);

  const board = page.locator(".attendance-list");
  const show = board.getByRole("button", { name: revealLabel });
  await show.scrollIntoViewIfNeeded();
  await expect(board.locator(".attendance-count")).toContainText("2 pessoas confirmadas");
  await expect(page.getByRole("button", { name: "Continuar com Google" })).toBeEnabled();
  await expect(show).toHaveAttribute("aria-expanded", "false");
  await expect(board.getByRole("region", { name: "Lista pública de presenças" })).toHaveCount(0);
  expect(await board.ariaSnapshot()).not.toContain("Aurora");
  expect(loads).toEqual([]);
  await expect.poll(() => events(request, "confirmation_list_viewed")).toHaveLength(1);
  await board.screenshot({ path: info.outputPath("guest-list-covered.png") });
  const box = await board.boundingBox();

  await page.route(attendanceEndpoint, route => route.fulfill({ status: 503, json: { error: "unavailable" } }), { times: 1 });
  await show.focus();
  await page.keyboard.press("Enter");
  const retry = board.getByRole("button", { name: "Tentar abrir de novo" });
  await expect(retry).toBeFocused();
  await expect(retry).toHaveAttribute("aria-expanded", "false");
  await expect(board.getByRole("alert")).toContainText("Tente de novo");
  await expect.poll(() => events(request, "confirmation_list_load_failed")).toHaveLength(1);
  expect(await events(request, "confirmation_list_revealed")).toHaveLength(0);

  const response = page.waitForResponse(response => response.url().endsWith("/api/attendance") && response.ok());
  await page.keyboard.press("Space");
  const publicAttendance = await response;
  expect(publicAttendance.headers()["cache-control"]).toContain("no-store");
  expect(await publicAttendance.json()).toMatchObject({ going: 2, guests: [{ display_name: "Aurora", avatar_url: null }] });
  const hide = board.getByRole("button", { name: "Esconder a lista" });
  await expect(hide).toHaveAttribute("aria-expanded", "true");
  await expect(hide).toBeFocused();
  const region = board.getByRole("region", { name: "Lista pública de presenças" });
  await expect(region.getByText("Aurora", { exact: true })).toBeVisible();
  expect(await region.ariaSnapshot()).not.toContain("Segredo");
  expect(await region.locator(".guest-chips").evaluate(el => getComputedStyle(el.parentElement!).transform)).toBe("none");
  expect((await board.boundingBox())!.height).toBeCloseTo(box!.height, 0);
  await board.screenshot({ path: info.outputPath("guest-list-revealed.png") });
  await expect.poll(() => events(request, "confirmation_list_revealed")).toMatchObject([{ section: "presenca", properties: { confirmedGuests: 2 } }]);

  await page.keyboard.press("Enter");
  await expect(show).toBeFocused();
  await expect(show).toHaveAttribute("aria-expanded", "false");
  await expect(board.getByText("Aurora", { exact: true })).toHaveCount(0);
  await expect.poll(() => events(request, "confirmation_list_hidden")).toHaveLength(1);
  await show.click();
  await expect(region.getByText("Aurora", { exact: true })).toBeVisible();
  await expect.poll(() => events(request, "confirmation_list_revealed")).toHaveLength(2);
  expect(loads).toEqual(["GET", "GET", "GET"]);
  expect(await events(request, "confirmation_list_viewed")).toHaveLength(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a brief pass over a section does not count as exposure", async ({ page, context, request }) => {
  await context.addCookies([{ name: ANALYTICS_PREFERENCE_COOKIE, value: "allow", url: "http://localhost:3101" }]);
  await page.clock.install();
  await page.goto("/");
  await page.bringToFront();
  await expect.poll(() => events(request, "page_viewed")).toHaveLength(1);
  const exposures = async () => (await events(request, "section_viewed")).filter(row => row.section === "como");
  const show = (id: string) => page.locator(id).evaluate(el => {
    el.scrollIntoView({ block: "start", behavior: "instant" });
    // Schedule the tracker before advancing the fake clock. Chromium can defer its native scroll event.
    window.dispatchEvent(new Event("scroll"));
  });
  await show("#como");
  await page.clock.runFor(150);
  await show("#inicio");
  await page.clock.runFor(1500);
  expect(await exposures()).toHaveLength(0);
  await show("#como");
  await page.clock.runFor(1600);
  await expect.poll(exposures).toHaveLength(1);
  await show("#inicio");
  await page.clock.runFor(750);
  await show("#como");
  await page.clock.runFor(1600);
  await expect.poll(async () => (await events(request, "section_revisited")).filter(row => row.section === "como")).toHaveLength(1);
  expect(await exposures()).toHaveLength(1);
  await page.clock.fastForward(15_000);
  await page.clock.runFor(1_000);
  await expect.poll(async () => (await events(request, "session_activity")).some(row =>
    JSON.stringify(row.properties).includes('"section":"como"'))).toBe(true);
  expect(await events(request, "navigation_clicked")).toHaveLength(0);
});

test("consenting navigation, RSVP retries and saved artwork positions share one session", async ({ page, context, request, isMobile }) => {
  test.setTimeout(60_000);
  await request.post(`${fixture}/__control`, { data: { populateAttendance: true } });
  await page.goto("/");
  await allowMetrics(page);
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect.poll(async () => (await events(request, "section_viewed")).filter(row => row.section === "inicio")).toHaveLength(1);
  await visitFromMenu(page, isMobile, "Onde");
  await expect(page).toHaveURL(/#onde$/);
  await expect.poll(async () => (await events(request, "section_viewed")).filter(row => row.section === "onde")).toHaveLength(1);
  await expect.poll(() => events(request, "navigation_clicked")).toMatchObject([
    { section: "onde", properties: { source: isMobile ? "mobile" : "desktop", currentSection: "inicio" } },
  ]);
  await page.reload();
  await expect(page).toHaveURL(/#onde$/);
  await visitFromMenu(page, isMobile, "Onde");
  await expect.poll(() => events(request, "navigation_clicked")).toHaveLength(2);
  expect((await events(request, "section_viewed")).filter(row => row.section === "onde")).toHaveLength(1);
  await page.getByRole("link", { name: /Eu vou!/ }).click();
  const show = page.getByRole("button", { name: revealLabel });
  await show.click();
  await expect(page.getByRole("region", { name: "Lista pública de presenças" })).toBeVisible();
  await page.locator("#presenca").evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await expect.poll(() => events(request, "rsvp_section_viewed")).toHaveLength(1);
  expect(await events(request, "rsvp_started")).toHaveLength(0);
  await login(page);
  await expect.poll(() => events(request, "rsvp_started")).toHaveLength(1);
  await page.getByRole("textbox", { name: "Nome", exact: true }).fill("   ");
  await page.getByRole("button", { name: "Salvar minha resposta" }).click();
  await expect(page.getByText("Conta pra gente seu nome.")).toBeVisible();
  await expect.poll(() => events(request, "rsvp_failed")).toMatchObject([{ properties: { category: "validation" } }]);
  expect(await events(request, "rsvp_completed")).toHaveLength(0);
  await page.getByRole("textbox", { name: "Nome", exact: true }).fill("Maria Teste");
  await page.getByRole("button", { name: "Salvar minha resposta" }).click();
  await expect(page.getByText("Seu lugar ao sol tá garantido!")).toBeVisible();
  await expect.poll(() => events(request, "rsvp_completed")).toHaveLength(1);
  await expect.poll(() => events(request, "rsvp_submitted")).toHaveLength(2);

  await page.getByRole("link", { name: "Escolher meu lugar na praia!" }).click();
  await page.locator(".beach-camera").scrollIntoViewIfNeeded();
  await expect.poll(() => events(request, "playground_viewed")).toMatchObject([{ properties: { scene: "copacabana-v1" } }]);

  async function chooseSticker(edit: boolean) {
    await page.getByRole("button", { name: edit ? "Editar meu lugar" : "Escolher figurinha" }).click();
    await page.getByRole("button", { name: "Siri do saque" }).click();
    await page.getByRole("button", { name: "Usar esta figurinha" }).click();
  }
  async function saveSticker() {
    await page.getByRole("button", { name: "Guardar lugar" }).click();
    await expect(page.locator(".beach-feedback")).toHaveText("Lugar guardado!");
    const { placements } = await (await request.get(`${fixture}/__state`)).json();
    return placements["guest-test-maria"];
  }

  await chooseSticker(false);
  await page.getByRole("button", { name: "Cadeiras", exact: true }).click();
  await expect.poll(() => events(request, "sticker_selected")).toMatchObject([
    { properties: { scene: "copacabana-v1", stickerId: "siri", collectionId: "beach" } },
  ]);
  expect(await events(request, "sticker_placed")).toHaveLength(0);
  await request.post(`${fixture}/__control`, { data: { failSave: true } });
  await page.getByRole("button", { name: "Guardar lugar" }).click();
  await expect(page.locator(".beach-feedback")).toHaveText("Não deu para guardar agora. Tente de novo.");
  expect(await events(request, "sticker_placed")).toHaveLength(0);
  await request.post(`${fixture}/__control`, { data: { failSave: false } });
  const saved = await saveSticker();
  await expect.poll(() => events(request, "sticker_placed")).toHaveLength(1);
  const [placed] = await events(request, "sticker_placed");
  expect(placed.properties).toMatchObject({ stickerId: "siri", collectionId: "beach", placementId: expect.any(String) });
  const props = placed.properties as { x: number; y: number; placementId: string };
  expect(props.placementId).not.toBe(saved.id);
  expect(props.x).toBeCloseTo(feet(saved).x, 4);
  expect(props.y).toBeCloseTo(feet(saved).y, 4);

  await page.reload();
  await expect(page.getByRole("button", { name: "Figurinha de Maria" })).toBeVisible();
  expect(await events(request, "sticker_placed")).toHaveLength(1);
  await chooseSticker(true);
  await page.getByRole("button", { name: "Gazebo", exact: true }).click();
  await page.getByRole("button", { name: /Mover .* com as setas/ }).press("ArrowLeft");
  const moved = await saveSticker();
  await expect.poll(() => events(request, "sticker_repositioned")).toHaveLength(1);
  const [repositioned] = await events(request, "sticker_repositioned");
  expect(repositioned.properties).toMatchObject({ placementId: props.placementId, previousX: props.x, previousY: props.y });
  const movedProps = repositioned.properties as { x: number; y: number };
  expect(movedProps.x).toBeCloseTo(feet(moved).x, 4);
  expect(movedProps.y).toBeCloseTo(feet(moved).y, 4);
  expect(await events(request, "sticker_placed")).toHaveLength(1);

  const rows = await events(request);
  expect(rows.every(row => row.visitor_id === placed.visitor_id && row.session_id === placed.session_id)).toBe(true);
  expect(rows.filter(row => row.name === "rsvp_started")).toHaveLength(1);
  expect(rows.filter(row => row.name === "sticker_picker_opened")).toHaveLength(2);
  const occurred = (name: string) => rows.find(row => row.name === name)!.occurred_at;
  const journey = ["confirmation_list_revealed", "rsvp_started", "rsvp_submitted", "rsvp_completed", "sticker_placed", "sticker_repositioned"];
  expect(journey.map(occurred)).toEqual(journey.map(occurred).sort());
  expect(JSON.stringify(rows)).not.toMatch(/Maria|Aurora|Segredo|guest-test|\/beach\/|\.webp/);
  await test.info().attach("Persisted invitation journey", {
    body: JSON.stringify(rows.toSorted((a, b) => a.occurred_at.localeCompare(b.occurred_at)), null, 2),
    contentType: "application/json",
  });

  const day = recentDates(1, new Date(placed.occurred_at)).to;
  await context.clearCookies();
  await request.post(`${fixture}/__control`, { data: { nextOrganizer: true } });
  await page.goto("/?organizer=1#presenca");
  await login(page);
  await page.goto(`/admin/analytics/spatial?de=${day}&ate=${day}&figurinha=siri`);
  await expect(page.getByRole("heading", { name: "Mapa da praia" })).toBeVisible();
  await expect(page.getByText(/Não há dados suficientes/)).toBeVisible();
});

test("declining metrics preserves the guest reveal and playground while the empty state is clear", async ({ page, request }) => {
  const analyticsRequests: string[] = [];
  page.on("request", request => {
    if (request.url().endsWith(endpoint)) analyticsRequests.push(request.method());
  });
  await page.goto("/#presenca");
  await expect(page.getByText("Ninguém confirmou presença ainda.")).toBeVisible();
  await expect(page.getByRole("button", { name: revealLabel })).toHaveCount(0);
  await preferences(page);
  await page.getByRole("button", { name: "Não permitir métricas" }).click();
  await request.post(`${fixture}/__control`, { data: { populateAttendance: true } });
  await page.reload();
  await page.getByRole("button", { name: revealLabel }).click();
  await expect(page.getByRole("region", { name: "Lista pública de presenças" }).getByText("Aurora")).toBeVisible();
  await page.getByRole("button", { name: "Esconder a lista" }).click();
  await login(page);
  await page.getByRole("button", { name: "Salvar minha resposta" }).click();
  await page.getByRole("link", { name: "Escolher meu lugar na praia!" }).click();
  await page.getByRole("button", { name: "Escolher figurinha" }).click();
  await page.getByRole("button", { name: "Usar esta figurinha" }).click();
  await page.getByRole("button", { name: "Guardar lugar" }).click();
  await expect(page.locator(".beach-feedback")).toHaveText("Lugar guardado!");
  const { placements } = await (await request.get(`${fixture}/__state`)).json();
  expect(placements["guest-test-maria"]).toMatchObject({ sticker_id: "levantadora" });
  expect(analyticsRequests).toEqual([]);
  expect(await events(request)).toEqual([]);
});
