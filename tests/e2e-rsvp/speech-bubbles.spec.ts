import { expect, test, type Route } from "@playwright/test";

const fixture = "http://127.0.0.1:54326";
const firstSpeech = "A próxima é nossa! 🏐";
const capture = {
  scale: "css" as const,
  style: ".skip-link:not(:focus), nextjs-portal { display: none !important }",
};

test.beforeEach(async ({ page, request }) => {
  expect((await request.post(fixture + "/__reset")).ok()).toBe(true);
  expect((await request.post(fixture + "/__control", { data: { populateBeach: "speech" } })).ok()).toBe(true);
  await page.route("**/api/weather", (route) => route.fulfill({ status: 503, json: { weather: null } }));
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("speech modes support hover, keyboard and touch and fit the edges of the illustrated scene", async ({ page }, info) => {
  await page.goto("/#expectativas");
  const map = page.locator(".beach-map");
  const layer = map.locator(".speech-bubble-layer");
  const notes = layer.locator(".speech-bubble");
  const camera = map.locator(".beach-camera");
  const interactive = map.getByRole("radio", { name: "Interativo" });
  const all = map.getByRole("radio", { name: "Todas" });
  const hidden = map.getByRole("radio", { name: "Oculto" });
  const lia = map.getByRole("button", { name: "Figurinha de Lia" });
  const plain = map.getByRole("button", { name: "Figurinha de Iara" });

  await expect(interactive).toBeChecked();
  await expect(notes).toHaveCount(0);
  await camera.focus();
  await page.keyboard.press("Tab");
  await expect(lia).toBeFocused();
  await expect(lia).toHaveAccessibleDescription(firstSpeech);
  await expect(notes).toHaveText(firstSpeech);
  await lia.press("Escape");
  await expect(notes).toHaveCount(0);

  if (info.project.name === "mobile") {
    await lia.tap();
    await expect(notes).toHaveText(firstSpeech);
    await expect(map.locator(".beach-discovery")).toContainText("Lia");
    await lia.tap();
  } else {
    await lia.hover();
    await expect(notes).toHaveText(firstSpeech);
    await plain.hover();
  }
  await expect(notes).toHaveCount(0);
  await expect(plain).not.toHaveAttribute("aria-describedby");

  await interactive.focus();
  await page.keyboard.press("ArrowRight");
  await expect(all).toBeChecked();
  await expect(notes).toHaveCount(3);
  await expect(notes.last()).toBeVisible();
  const boxes = await notes.evaluateAll((elements) => {
    const view = elements[0].closest(".beach-map-frame")!.getBoundingClientRect();
    return elements.map((element) => {
      const box = element.getBoundingClientRect();
      return { left: box.left - view.left, top: box.top - view.top,
        right: box.right - view.left, bottom: box.bottom - view.top,
        width: view.width, height: view.height };
    });
  });
  for (const [index, box] of boxes.entries()) {
    expect(box.left).toBeGreaterThanOrEqual(5);
    expect(box.top).toBeGreaterThanOrEqual(5);
    expect(box.right).toBeLessThanOrEqual(box.width - 5);
    expect(box.bottom).toBeLessThanOrEqual(box.height - 5);
    for (const other of boxes.slice(index + 1)) {
      expect(Math.min(box.right, other.right) <= Math.max(box.left, other.left)
        || Math.min(box.bottom, other.bottom) <= Math.max(box.top, other.top)).toBe(true);
    }
  }
  await map.locator(".beach-art").evaluate((image: HTMLImageElement) => image.decode());
  await map.screenshot({ ...capture, path: info.outputPath("speech-bubbles.png") });

  await page.keyboard.press("ArrowRight");
  await expect(hidden).toBeChecked();
  await expect(notes).toHaveCount(0);
  await expect(lia).not.toHaveAttribute("aria-describedby");
  await lia.click();
  await expect(notes).toHaveCount(0);
  await expect(map.locator(".beach-discovery")).toContainText("Lia");
  await all.check();
  await expect(notes).toHaveCount(3);
  const zoomIn = map.getByRole("button", { name: "Aumentar zoom" });
  await zoomIn.click();
  await zoomIn.click();
  await expect(zoomIn).toBeDisabled();
  const nearLeft = notes.filter({ hasText: firstSpeech });
  const nearRight = notes.filter({ hasText: "Já reservei" });
  await map.getByRole("button", { name: "Figurinha de Davi" }).click();
  await expect(nearLeft).toBeHidden();
  await expect(nearRight).toBeVisible();
  await lia.click();
  await expect(nearLeft).toBeVisible();
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ ...viewport, width: viewport.width < 600 ? 820 : 390 });
  await expect(nearLeft).toBeVisible();
  await expect(nearRight).toBeHidden();
});

test("guests can save a sticker without a message, then create, edit and remove plain-text speech", async ({ page, request }, info) => {
  test.setTimeout(60_000);
  await page.goto("/#presenca");
  await page.getByRole("button", { name: "Continuar com Google" }).click();
  await page.getByLabel(/Quero aparecer na lista/).check();
  await page.getByRole("button", { name: "Salvar minha resposta" }).click();
  await page.getByRole("link", { name: "Escolher meu lugar na praia!" }).click();
  const beach = page.locator(".beach-experience");
  const editor = beach.locator(".beach-editor");
  const field = editor.getByRole("textbox", { name: "O que seu personagem está dizendo?" });
  const save = editor.getByRole("button", { name: "Guardar lugar" });
  const feedback = beach.locator(".beach-feedback");
  const mine = beach.getByRole("button", { name: "Figurinha de Maria" });
  const notes = beach.locator(".speech-bubble-layer .speech-bubble");
  await beach.getByRole("button", { name: "Escolher figurinha" }).click();
  await page.getByRole("button", { name: "Usar esta figurinha" }).click();
  await expect(field).toHaveValue("");
  await expect(editor.locator(".speech-bubble")).toHaveCount(0);
  await field.fill("   ");
  await save.click();
  await expect(mine).toBeVisible();
  await expect(mine).not.toHaveAttribute("aria-describedby");
  await beach.getByRole("button", { name: "Adicionar mensagem" }).click();
  await expect(field).toBeFocused();

  await field.fill("🏐".repeat(81));
  await expect(editor).toContainText("81/80");
  await expect(save).toBeDisabled();
  await field.fill("🏐".repeat(80));
  await expect(editor).toContainText("80/80");
  await expect(save).toBeEnabled();

  // Keep this an authenticated Server Action request while substituting the
  // placement data after the UI checks have already run.
  const replacePlacement = async (changes: object) => {
    const routePattern = "**/*";
    const replace = async (route: Route) => {
      const req = route.request();
      if (!req.headers()["next-action"]) return route.fallback();
      const args = req.postDataJSON();
      args[1] = { ...args[1], ...changes };
      await route.continue({ postData: JSON.stringify(args) });
    };
    await page.route(routePattern, replace);
    await Promise.all([
      page.waitForResponse((response) => Boolean(response.request().headers()["next-action"])),
      save.click(),
    ]);
    await page.unroute(routePattern, replace);
  };
  await field.fill("Vôlei na praia!");
  await replacePlacement({ speech_message: "🏐".repeat(81) });
  await expect(feedback).toContainText("até 80 caracteres");
  await field.fill("Bora jogar?");
  await replacePlacement({ guest_id: "sample-Lia", speech_message: "Mensagem de outra pessoa" });
  await expect(feedback).toContainText("Escolha uma figurinha");
  const fixtureState = await (await request.get(fixture + "/__state")).json();
  expect(fixtureState.placements["sample-Lia"].speech_message).toBe(firstSpeech);
  expect(fixtureState.placements["guest-test-maria"].speech_message).toBeNull();

  const message = "Ação na areia! 🏐";
  await field.fill(message);
  await expect(editor.locator(".speech-bubble")).toHaveText(message);
  const draft = beach.locator(".draft-sticker");
  const draftNote = notes.filter({ hasText: message });
  await expect(draftNote).toBeVisible();
  const draftLink = () => draftNote.evaluate((element: HTMLElement) => {
    const note = element.getBoundingClientRect();
    const frame = element.closest(".beach-map-frame")!;
    const stage = frame.querySelector(".beach-stage")!.getBoundingClientRect();
    const anchor = frame.querySelector<HTMLElement>(".draft-control")!;
    const sprite = anchor.getBoundingClientRect();
    const center = sprite.left + sprite.width * parseFloat(anchor.style.getPropertyValue("--hit-x")) / 100;
    const tail = element.dataset.side === "right" ? note.left : element.dataset.side === "left" ? note.right
      : note.left + parseFloat(element.style.getPropertyValue("--speech-tail"));
    return { stickerX: center - stage.left, tailDistance: Math.abs(tail - center) };
  });
  const { stickerX } = await draftLink();
  await draft.press("Shift+ArrowRight");
  await expect.poll(async () => (await draftLink()).stickerX).toBeGreaterThan(stickerX + 5);
  await expect.poll(async () => (await draftLink()).tailDistance).toBeLessThan(18);
  await editor.screenshot({ ...capture, path: info.outputPath("speech-composer.png") });
  await save.click();
  await expect(feedback).toHaveText("Lugar guardado!");
  await page.reload();
  await expect(mine).toHaveAccessibleDescription(message);
  await beach.getByRole("button", { name: "Editar mensagem" }).click();
  await expect(field).toHaveValue(message);
  const edited = "<b>Vôlei, sol e mar! 🌊</b>";
  await field.fill(edited);
  await save.click();
  await expect(mine).toHaveAccessibleDescription(edited);
  await mine.click();
  await expect(notes).toHaveText(edited);
  await expect(notes.locator("b")).toHaveCount(0);
  await beach.getByRole("button", { name: "Editar mensagem" }).click();
  await editor.getByRole("button", { name: "Remover mensagem" }).click();
  await expect(field).toHaveValue("");
  await save.click();
  await page.reload();
  await expect(mine).toBeVisible();
  await expect(mine).not.toHaveAttribute("aria-describedby");
});

test("organizers can remove a public speech bubble and keep its sticker", async ({ page, request }) => {
  expect((await request.post(fixture + "/__control", { data: { nextOrganizer: true } })).ok()).toBe(true);
  await page.goto("/#presenca");
  await page.getByRole("button", { name: "Continuar com Google" }).click();
  await expect(page.getByRole("textbox", { name: "Nome", exact: true })).toBeVisible();
  await page.goto("/organizador");
  const row = page.getByRole("row").filter({ hasText: "Lia" });
  await expect(row).toContainText(firstSpeech);
  await row.getByRole("button", { name: "Remover mensagem da figurinha" }).click();
  await expect(row.getByRole("status")).toHaveText("Mensagem da figurinha removida.");
  await expect(row).not.toContainText(firstSpeech);
  await page.goto("/#expectativas");
  const lia = page.getByRole("button", { name: "Figurinha de Lia" });
  await expect(lia).toBeVisible();
  await expect(lia).not.toHaveAttribute("aria-describedby");
});
