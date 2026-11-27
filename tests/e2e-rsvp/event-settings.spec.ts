import { expect, test } from "@playwright/test";
import pg from "pg";
import { currentEvent } from "../fixtures/event";

const fixture = "http://127.0.0.1:54326";
const settings = "/admin/event";

test("organizer updates the invitation, keeps existing data, and loses write access when signed out", async ({ page, request }) => {
  const connectionString = process.env.PESCA_TEST_OWNER_URL!;
  const target = new URL(connectionString);
  expect(target.username).toBe("pesca_test_owner");
  expect(target.searchParams.get("host")).toMatch(/\/pesca-test-\w+$/);
  const db = new pg.Client({ connectionString });
  await db.connect();
  try {
    expect((await request.post(`${fixture}/__reset`)).ok()).toBe(true);
    expect((await request.post(`${fixture}/__control`, { data: { populateAttendance: true } })).ok()).toBe(true);
    const before = await (await request.get(`${fixture}/__state`)).json();
    expect(Object.keys(before.rows).length).toBeGreaterThan(0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/api/weather", route => route.fulfill({ status: 503, json: { weather: null } }));
    await page.goto(settings);
    await expect(page.getByText("Acesso restrito ao organizador.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Salvar configurações" })).toHaveCount(0);

    expect((await request.post(`${fixture}/__control`, { data: { nextOrganizer: true } })).ok()).toBe(true);
    await page.goto("/#presenca");
    await page.getByRole("button", { name: "Continuar com Google" }).click();
    await expect(page.getByRole("textbox", { name: "Nome", exact: true })).toBeVisible();
    await page.goto("/organizador");
    await page.getByRole("link", { name: "Configurações do evento" }).click();
    const start = page.getByLabel("Data e hora de início");
    const end = page.getByLabel("Data e hora de término");
    const location = page.getByLabel("Nome do local");
    const save = page.getByRole("button", { name: "Salvar configurações" });
    await expect(start).toHaveValue("2027-01-07T09:00");
    await start.fill("2027-01-07T20:00");
    await save.click();
    await expect(end).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("O término deve ser posterior ao início.")).toBeVisible();
    await page.getByRole("button", { name: "Descartar alterações" }).click();
    await expect(start).toHaveValue("2027-01-07T09:00");

    await start.fill("2027-02-21T10:30");
    await end.fill("2027-02-21T18:00");
    await location.fill("Praia Sintética");
    await page.getByLabel("Ponto de encontro").fill("Posto 5");
    await page.getByLabel("Latitude").fill("");
    await page.getByLabel("Longitude").fill("");
    await expect(page.getByText(/As confirmações existentes serão preservadas/)).toBeVisible();
    await expect(save).toBeDisabled();
    await page.getByRole("checkbox", { name: "Entendi. Quero salvar a alteração." }).check();
    await save.click();
    await expect(page.getByRole("status")).toContainText("Configurações salvas.");
    await page.getByRole("link", { name: "Abrir convite" }).click();
    await expect(page.locator(".calendar-selected")).toContainText("21");
    await expect(page.locator("#quando time")).toContainText("fevereiro");
    await expect(page.locator(".location-name")).toContainText("Praia Sintética");
    await expect(page.getByRole("link", { name: "Abrir no Google Maps" })).toHaveAttribute("href", /Posto%205.*Praia%20Sint/);
    await expect.poll(() => page.locator('meta[property="og:description"]').getAttribute("content")).toContain("Praia Sintética");
    const calendarHref = (await page.getByRole("link", { name: "Adicionar ao calendário" }).getAttribute("href"))!;
    const calendar = await page.request.get(calendarHref);
    expect(await calendar.text()).toContain("DTSTART:20270221T133000Z");
    const image = (await page.locator('meta[property="og:image"]').getAttribute("content"))!;
    const card = await page.request.get(new URL(image).pathname + new URL(image).search);
    expect(card.ok()).toBe(true);
    expect(card.headers()["content-type"]).toContain("image/png");
    expect(await (await request.get(`${fixture}/__state`)).json()).toEqual(before);

    await page.goto(settings);
    await location.fill("Praia Bloqueada");
    await page.getByRole("checkbox", { name: "Entendi. Quero salvar a alteração." }).check();
    expect((await request.post(`${fixture}/__control`, { data: { revokeSessions: true } })).ok()).toBe(true);
    await save.click();
    await expect(page.getByRole("status")).toContainText("Acesso restrito ao organizador.");
    await page.goto("/");
    await expect(page.locator(".location-name")).toContainText("Praia Sintética");

  } finally {
    await db.query(`update pesca.events set revision = 1, starts_at = $2, ends_at = $3,
      location_name = $4, meeting_point = $5, latitude = $6, longitude = $7 where id = $1`,
    [currentEvent.id, currentEvent.starts_at, currentEvent.ends_at, currentEvent.location_name,
      currentEvent.meeting_point, currentEvent.latitude, currentEvent.longitude]);
    await db.end();
  }
});

test("a switched invitation rejects a stale tab and starts with an independent dashboard", async ({ page, request }) => {
  const connectionString = process.env.PESCA_TEST_OWNER_URL!;
  const target = new URL(connectionString);
  expect(target.username).toBe("pesca_test_owner");
  expect(target.searchParams.get("host")).toMatch(/\/pesca-test-\w+$/);
  const db = new pg.Client({ connectionString });
  await db.connect();
  let next: string | undefined;
  try {
    expect((await request.post(`${fixture}/__reset`)).ok()).toBe(true);
    expect((await request.post(`${fixture}/__control`, { data: { nextOrganizer: true, analyticsReportSample: true } })).ok()).toBe(true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/api/weather", route => route.fulfill({ status: 503, json: { weather: null } }));
    await page.goto("/#presenca");
    await page.getByRole("button", { name: "Continuar com Google" }).click();
    await expect(page.getByRole("textbox", { name: "Nome", exact: true })).toBeVisible();
    const filters = "?de=2026-11-11&ate=2026-11-12";
    const dashboard = await page.context().newPage();
    await dashboard.goto(`/admin/analytics${filters}`);
    await expect(dashboard.getByRole("heading", { name: "Nenhum evento rastreado neste recorte" })).toHaveCount(0);
    const before = (await db.query("select count(*)::integer as count from pesca.analytics_events")).rows[0].count;
    next = (await db.query(`insert into pesca.events
      select * from jsonb_populate_record(null::pesca.events, $1) returning id`,
    [{ ...currentEvent, id: crypto.randomUUID(), name: "Vôlei Futuro" }])).rows[0].id;
    await db.query("update pesca.active_event set event_id = $1", [next]);

    await page.getByRole("button", { name: "Salvar minha resposta" }).click();
    await expect(page.getByRole("status")).toContainText("O evento mudou.");
    expect((await page.request.get("/api/attendance", { headers: { "x-event-id": currentEvent.id } })).status()).toBe(409);
    await dashboard.reload();
    await expect(dashboard.getByRole("heading", { name: "Nenhum evento rastreado neste recorte" })).toBeVisible();
    await page.reload();
    await expect(page.locator("h1")).toContainText("FUTURO");
    await expect(page.getByRole("button", { name: "Salvar minha resposta" })).toBeVisible();
    expect((await db.query("select count(*)::integer as count from pesca.analytics_events")).rows[0].count).toBe(before);
  } finally {
    if (next) {
      await db.query("update pesca.active_event set event_id = $1", [currentEvent.id]);
      await db.query("delete from pesca.events where id = $1", [next]);
    }
    await db.end();
  }
});
