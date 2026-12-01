import assert from "node:assert/strict";
import test from "node:test";
import { destination, scenePoint, placementAt } from "../lib/beach";
import { beachScene } from "../lib/beach-art";
import { stickerCoordinates } from "../lib/analytics/stickers";
import { spatialChart } from "../lib/analytics/spatial/chart-data";
import { readSpatialFilters, spatialHref } from "../lib/analytics/spatial/filters";
import { cellPosition, heatContours, project, zonePath } from "../lib/analytics/spatial/visualization";
import type { SpatialReport } from "../lib/analytics/spatial/contract";

const grid = { columns: 24, rows: 16 } as const;
const date = new Date("2026-11-12T01:30:00.000Z");

test("the SVG and responsive playground use the same uncropped ground coordinates", () => {
  const expected = { x: 0.82, y: 0.4 };
  for (const rect of [
    { left: 38, top: 80, width: 1200, height: 800 },
    { left: -302, top: 96, width: 720, height: 480 },
    { left: -637, top: -305, width: 1800, height: 1200 },
  ]) {
    const client = { x: rect.left + rect.width * expected.x, y: rect.top + rect.height * expected.y };
    const position = scenePoint(client, rect);
    const anchor = stickerCoordinates(placementAt({ ...position, zone_id: "gazebo" }, "leque"));
    assert.deepEqual(anchor, expected);
    assert.deepEqual(project(anchor, beachScene), { x: 1259.52, y: 409.6 });
  }
  assert.deepEqual(project({ x: 0, y: 0 }, beachScene), { x: 0, y: 0 });
  assert.deepEqual(project({ x: 1, y: 1 }, beachScene), { x: 1536, y: 1024 });
  assert.equal(zonePath([[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }]], beachScene), "M0,0 L1536,0 L0,1024 Z");
});

test("spatial filters validate catalog matches, dates, scene and round-trip the query", () => {
  const result = readSpatialFilters({
    de: "2026-11-01", ate: "2026-11-12", zona: "coolers",
    colecao: "beach", figurinha: "coco", interacao: "sticker_placed",
  }, date);
  assert.ok(result.filters);
  const next = Object.fromEntries(new URL(spatialHref(result.filters), "https://example.test").searchParams);
  assert.deepEqual(readSpatialFilters(next, date).filters, result.filters);
  assert.equal(readSpatialFilters({}, date).filters?.to, "2026-11-11");
  for (const invalid of [
    { cena: "copacabana-v2" }, { de: "2025-01-01" }, { ate: "2026-11-01" },
    { de: ["2026-11-01", "2026-11-02"] }, { colecao: "haikyu", figurinha: "coco" },
    { zona: "another-zone" }, { interacao: "playground_viewed" },
  ]) assert.equal(readSpatialFilters(invalid, date).filters, null);
});

test("placement and analytics agree on the playable boundary after panning and zooming", () => {
  const rect = { left: -650, top: -380, width: 1200, height: 800 };
  for (const [x, expected] of [[.02, .045], [.98, .955]]) {
    const intended = scenePoint({ x: rect.left + rect.width * x, y: rect.top + rect.height * .99 }, rect);
    const placement = placementAt(destination(intended, [], true, "siri"), "siri");
    assert.deepEqual(stickerCoordinates(placement), { x: expected, y: .976 });
  }
});

test("density estimates are deterministic, weighted and respond to bandwidth", () => {
  const cell = { row: 8, col: 4, total: 12, layer: "sticker_placed" } as const;
  assert.deepEqual(cellPosition(cell, grid, beachScene), { x: 288, y: 544 });
  assert.deepEqual(heatContours([], grid, beachScene, 60), []);
  const contours = heatContours([cell], grid, beachScene, 60);
  assert.ok(contours.length > 1);
  assert.ok(contours.every(({ path }) => path.startsWith("M")));
  assert.deepEqual(heatContours([cell], grid, beachScene, 60), contours);
  assert.notDeepEqual(heatContours([cell], grid, beachScene, 100), contours);
  const weaker = heatContours([{ ...cell, total: 3 }], grid, beachScene, 60);
  assert.ok(weaker.at(-1)!.value < contours.at(-1)!.value);
});

test("activity data leaves unavailable days blank and follows the interaction filter", () => {
  const { filters } = readSpatialFilters({ de: "2026-11-10", ate: "2026-11-12", interacao: "sticker_repositioned" });
  assert.ok(filters);
  const activity: SpatialReport["activity"] = [{ day: "2026-11-11", name: "sticker_repositioned", total: 18 }];
  const chart = spatialChart(activity, filters);
  assert.equal(chart.buckets.length, 3);
  assert.deepEqual(chart.series, [{ id: "sticker_repositioned", label: "Reposicionamentos", values: [null, 18, null] }]);
});
