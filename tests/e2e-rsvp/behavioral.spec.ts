import { expect, test } from "@playwright/test";

const fixture = "http://127.0.0.1:54326";
const report = "/admin/analytics/behavioral?de=2026-11-10&ate=2026-11-16";

test("behavioral reports protect data and coordinate funnels, paths and URL segments", async ({ page, request }) => {
  expect((await request.post(`${fixture}/__reset`)).ok()).toBe(true);
  expect((await request.post(`${fixture}/__control`, { data: { nextOrganizer: true, analyticsBehavioralSample: true } })).ok()).toBe(true);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/weather", route => route.fulfill({ status: 503, json: { weather: null } }));
  const anonymous = await page.goto(report);
  expect(await anonymous?.headerValue("cache-control")).toContain("no-store");
  await expect(page.getByText("Acesso restrito ao organizador.")).toBeVisible();
  await page.goto("/#presenca");
  await page.getByRole("button", { name: "Continuar com Google" }).click();
  await expect(page.getByRole("textbox", { name: "Nome", exact: true })).toBeVisible();

  const response = await page.goto(report);
  expect(await response?.text()).not.toMatch(/private-browser|92000000|93000000|95000000|placementId/);
  await expect(page.getByRole("heading", { name: "Funis de conversão" })).toBeVisible();
  await page.getByRole("combobox", { name: "Funil", exact: true }).selectOption("playground");
  await page.getByRole("combobox", { name: "Exibir", exact: true }).selectOption("percent");
  await expect(page.getByRole("rowheader", { name: "Figurinha colocada" })).toBeVisible();
  const transition = page.getByRole("button", { name: /Convite → Detalhes da festa/ }).first();
  await transition.focus();
  await page.keyboard.press("Enter");
  await expect(transition).toHaveAttribute("aria-pressed", "true");
  await page.getByText("Ver transições em tabela", { exact: true }).click();
  await expect(page.getByRole("region", { name: "Transições por etapa" })).toBeVisible();
  await page.getByRole("button", { name: /^Quando/ }).click();
  await expect(page.getByRole("row", { name: /^Quando/ }).first()).toHaveAttribute("data-highlight", "true");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  expect(overflow).toBe(false);

  await page.getByRole("combobox", { name: "Segmento do relatório" }).selectOption("completed");
  await page.getByRole("combobox", { name: "Unidade de funis e percursos" }).selectOption("visitor");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page).toHaveURL(/segmento=completed.*unidade=visitor/);
  await expect(page.getByText(/funil de presença fica indisponível/)).toBeVisible();
  await page.getByRole("link", { name: "Limpar filtros" }).click();
  await expect(page).toHaveURL(/\/admin\/analytics\/behavioral$/);
  await expect(page.getByRole("combobox", { name: "Segmento do relatório" })).toHaveValue("all");
  await expect(page.getByRole("combobox", { name: "Unidade de funis e percursos" })).toHaveValue("session");
  expect(errors).toEqual([]);
});
