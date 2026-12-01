import { expect, test, type Locator } from "@playwright/test";
import { stickerCollections, stickers } from "../../lib/stickers";

const fixture = "http://127.0.0.1:54326";

test("the sticker album exposes every collection and keeps the selected chip in view", async ({ page, request, isMobile }, info) => {
  expect((await request.post(`${fixture}/__reset`)).ok()).toBe(true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#expectativas");
  await page.getByRole("button", { name: "Ver figurinhas" }).click();
  const album = page.getByRole("dialog");
  const collections = album.getByRole("group", { name: "Coleções" });
  const rail = album.locator(".album-collections-rail");
  const earlier = album.getByRole("button", { name: "Coleções anteriores" });
  const more = album.getByRole("button", { name: "Mais coleções" });
  const toggle = album.getByRole("button", { name: /Ver todas as coleções|Recolher coleções/ });
  const scroll = () => rail.evaluate((el) => el.scrollLeft);
  const fullyInView = async (chip: Locator) => {
    const [button, strip] = await Promise.all([chip.boundingBox(), rail.boundingBox()]);
    return button!.x >= strip!.x && button!.x + button!.width <= strip!.x + strip!.width;
  };
  const last = stickerCollections.at(-1)!;
  const lastChip = collections.getByRole("button", { name: last.name, exact: true });
  const capture = {
    style: "nextjs-portal { display: none !important }",
    scale: "css" as const,
  };

  await expect(more).toBeEnabled();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await album.screenshot({ ...capture, path: info.outputPath("collections-compact.png") });
  const start = await scroll();
  await more.press("Enter");
  await expect.poll(scroll).toBeGreaterThan(start);
  await expect(earlier).toBeEnabled();
  for (let presses = 0; presses < 4; presses++) {
    const before = await scroll();
    if (before <= 1) break;
    await earlier.click();
    await expect.poll(scroll).toBeLessThan(before);
  }
  await expect.poll(scroll).toBeLessThanOrEqual(1);
  await expect(earlier).toBeDisabled();

  const box = (await rail.boundingBox())!;
  if (isMobile) {
    const input = await page.context().newCDPSession(page);
    const y = box.y + box.height / 2;
    await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width - 20, y }] });
    for (const x of [box.x + box.width * .6, box.x + box.width * .35, box.x + 20]) {
      await input.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
    }
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await input.detach();
  } else {
    await rail.hover();
    await page.mouse.wheel(180, 0);
  }
  await expect.poll(scroll).toBeGreaterThan(0);

  await toggle.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(more).toHaveCount(0);
  await expect(collections.getByRole("button")).toHaveText([
    "Todos", /Meu personagem/, ...stickerCollections.map(({ name }) => new RegExp(`^${name}`)),
  ]);
  await expect.poll(() => rail.evaluate((el) => el.scrollWidth === el.clientWidth)).toBe(true);
  await album.screenshot({ ...capture, path: info.outputPath("collections-expanded.png") });
  await toggle.press("Escape");
  await expect(album).toBeVisible();
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await lastChip.press("Enter");
  await expect(lastChip).toBeFocused();
  await expect(lastChip).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.poll(() => fullyInView(lastChip)).toBe(true);
  await expect(more).toBeDisabled();
  const grid = album.getByRole("group", { name: `Figurinhas · ${last.name}` });
  await expect(grid.getByRole("button")).toHaveCount(last.ids.length);
  await expect(grid.getByRole("button", { name: stickers[last.ids[0]].name })).toHaveAttribute("aria-pressed", "true");

  await toggle.click();
  const regular = stickerCollections.find(({ groups }) => groups.length > 0)!;
  await collections.getByRole("button", { name: regular.name, exact: true }).click();
  const group = regular.groups.at(-1)!;
  await album.getByRole("group", { name: "Categorias" }).getByRole("button", { name: group.name, exact: true }).click();
  await expect(album.getByRole("group", { name: `Figurinhas · ${group.name}` }).getByRole("button")).toHaveCount(group.ids.length);
  await toggle.click();
  await collections.getByRole("button", { name: "Todos", exact: true }).click();
  await expect(album.getByRole("group", { name: "Figurinhas · Todos" }).getByRole("button")).toHaveCount(
    stickerCollections.reduce((count, item) => count + item.ids.length, 0),
  );

  await page.setViewportSize({ width: isMobile ? 320 : 768, height: 850 });
  await expect.poll(() => album.evaluate((el) => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(toggle).toBeVisible();
  await toggle.click();
  const longest = stickerCollections.reduce((a, b) => a.name.length > b.name.length ? a : b);
  const longestChip = collections.getByRole("button", { name: longest.name, exact: true });
  await longestChip.click();
  await expect(longestChip).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => fullyInView(longestChip)).toBe(true);

  if (!isMobile) {
    // Give the rail enough room to exercise the fit transition with the full catalog.
    await page.setViewportSize({ width: 2400, height: 900 });
    await album.evaluate((el) => { el.style.width = "calc(100% - 24px)"; });
    await expect(toggle).toHaveCount(0);
    await expect(more).toHaveCount(0);
    await expect(earlier).toHaveCount(0);
    await expect.poll(() => rail.evaluate((el) => el.scrollWidth === el.clientWidth)).toBe(true);
  }
});
