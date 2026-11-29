import { expect, test } from "@playwright/test";
import { stickerProfile } from "../../lib/beach-perspective";
import type { StickerId } from "../../lib/stickers";

const fixture = "http://127.0.0.1:54326";
const capture = {
  scale: "css" as const,
  style: ".skip-link:not(:focus), nextjs-portal { display: none !important }",
};

test.beforeEach(async ({ page, request }) => {
  expect((await request.post(fixture + "/__reset")).ok()).toBe(true);
  await page.route("**/api/weather", (route) => route.fulfill({ status: 503, json: { weather: null } }));
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("new sticker speech points to the speaker across the playground", async ({ page, request }, info) => {
  expect((await request.post(fixture + "/__control", { data: { populateBeach: "beach-guests" } })).ok()).toBe(true);
  await page.goto("/#expectativas");
  const map = page.locator(".beach-map");
  const images = map.locator(".placed-sticker img");
  await expect(images).toHaveCount(9);
  await images.evaluateAll((items) => Promise.all(items.map((image) => (image as HTMLImageElement).decode())));
  await map.locator(".beach-art").evaluate((image: HTMLImageElement) => image.decode());
  await map.locator(".beach-foreground").first().waitFor();
  await page.evaluate(async () => {
    const atlas = new Image();
    atlas.src = "/beach/foreground.webp";
    await atlas.decode();
  });
  await map.getByRole("radio", { name: "Todas" }).check();

  const speakers: [string, StickerId, string][] = [
    ["Simone", "defesa-em-mergulho", "Ainda dá!"],
    ["Joana", "mae-com-bebe", "Hora do colinho."],
    ["Nina", "canga-ao-vento", "Olha a brisa!"],
    ["Beto", "leitura-na-toalha", "Só mais uma página."],
    ["Cida", "canga-geometrica-na-cadeira", "Que sombra boa!"],
    ["Caio", "pai-e-filha", "Vamos passear?"],
  ];
  for (const [name, id, message] of speakers) {
    const sticker = map.getByRole("button", { name: `Figurinha de ${name}` });
    const bubble = map.locator(".speech-bubble").filter({ hasText: message });
    await expect(bubble).toHaveCSS("visibility", "visible");
    const speaker = stickerProfile(id).speaker!;
    await expect.poll(async () => {
      const image = (await sticker.locator("img").boundingBox())!;
      const tail = await bubble.evaluate((node) => {
        const bounds = node.getBoundingClientRect();
        const offset = parseFloat(node.style.getPropertyValue("--speech-tail"));
        switch (node.getAttribute("data-side")) {
          case "above": return { x: bounds.left + offset, y: bounds.bottom };
          case "below": return { x: bounds.left + offset, y: bounds.top };
          case "left": return { x: bounds.right, y: bounds.top + offset };
          default: return { x: bounds.left, y: bounds.top + offset };
        }
      });
      const x = image.x + image.width * speaker.x;
      const y = image.y + image.height * speaker.y;
      return Math.hypot(tail.x - x, tail.y - y);
    }, { message: `Speech tail for ${name}` }).toBeLessThan(28);
  }
  await map.screenshot({ ...capture, path: info.outputPath("beach-guests.png") });

  if (info.project.name === "mobile") {
    await map.getByRole("button", { name: "Aumentar zoom" }).click();
    await map.getByRole("button", { name: "Figurinha de Simone" }).tap();
    await expect(map.locator(".speech-bubble").filter({ hasText: "Ainda dá!" })).toBeVisible();
    await map.screenshot({ ...capture, path: info.outputPath("beach-guests-court-zoom.png") });
  }
});

test("a guest can save, restore and track a new sticker", async ({ page, request }) => {
  await page.goto("/#presenca");
  await page.getByText("Privacidade e métricas", { exact: true }).click();
  await page.getByRole("button", { name: "Permitir métricas", exact: true }).click();
  await page.getByRole("button", { name: "Continuar com Google" }).click();
  await page.getByLabel(/Quero aparecer na lista/).check();
  await page.getByRole("button", { name: "Salvar minha resposta" }).click();
  await page.getByRole("link", { name: "Escolher meu lugar na praia!" }).click();
  await page.getByRole("button", { name: "Escolher figurinha" }).click();
  const album = page.getByRole("dialog");
  await album.getByRole("button", { name: "Gente da praia", exact: true }).click();
  await album.getByRole("button", { name: "Esporte e movimento", exact: true }).click();
  await album.getByRole("button", { name: "Defesa de peixinho", exact: true }).click();
  await album.getByRole("button", { name: "Usar esta figurinha" }).click();
  const message = "Essa bola ainda é nossa!";
  await page.getByRole("textbox", { name: "O que seu personagem está dizendo?" }).fill(message);
  await page.getByRole("button", { name: "Mover Defesa de peixinho com as setas" }).press("ArrowRight");
  await page.getByRole("button", { name: "Guardar lugar" }).click();
  await expect(page.locator(".beach-feedback")).toHaveText("Lugar guardado!");
  await page.reload();
  const saved = page.getByRole("button", { name: "Figurinha de Maria" });
  await expect(saved.locator("img")).toHaveAttribute("src", "/beach/stickers/defesa-em-mergulho.webp");
  await expect(saved).toHaveAccessibleDescription(message);
  await expect.poll(async () => {
    const response = await request.get(fixture + "/__analytics");
    expect(response.ok()).toBe(true);
    const events: { name: string; properties: unknown }[] = await response.json();
    return events.filter(({ name }) => name === "sticker_selected" || name === "sticker_placed");
  }).toEqual(expect.arrayContaining(
    ["sticker_selected", "sticker_placed"].map((name) => expect.objectContaining({
      name,
      properties: expect.objectContaining({
        stickerId: "defesa-em-mergulho",
        collectionId: "gente-da-praia",
      }),
    })),
  ));
});
