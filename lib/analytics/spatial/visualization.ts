import { contourDensity } from "d3-contour";
import { geoPath } from "d3-geo";
import { scaleQuantize } from "d3-scale";
import type { NormalizedPosition, SpatialReport } from "./contract";

type SceneSize = { width: number; height: number };
type GridSize = SpatialReport["grid"];
type Cell = SpatialReport["cells"][number];
export const densityColors = ["#582e92", "#903193", "#c84679", "#ef714b", "#ffe26b"];

export function project(point: NormalizedPosition, scene: SceneSize) {
  return { x: point.x * scene.width, y: point.y * scene.height };
}

export function cellPosition({ row, col }: Cell, grid: GridSize, scene: SceneSize) {
  return project({ x: (col + 0.5) / grid.columns, y: (row + 0.5) / grid.rows }, scene);
}

export function zonePath(rings: NormalizedPosition[][], scene: SceneSize) {
  return rings.map((ring) => ring.map((point, index) => {
    const { x, y } = project(point, scene);
    return `${index === 0 ? "M" : "L"}${x},${y}`;
  }).join(" ") + " Z").join(" ");
}

export function heatContours(cells: Cell[], grid: GridSize, scene: SceneSize, bandwidth: number) {
  if (!cells.length) return [];
  const { width, height } = scene;
  const points = cells.map((cell) => ({ ...cellPosition(cell, grid, scene), total: cell.total }));
  const density = contourDensity<(typeof points)[number]>()
    .x(({ x }) => x)
    .y(({ y }) => y)
    .weight(({ total }) => total)
    .size([width, height])
    .cellSize(8)
    .bandwidth(bandwidth)
    .thresholds(9)(points);
  const color = scaleQuantize<string>().domain([0, density.at(-1)?.value ?? 1]).range(densityColors);
  const path = geoPath();
  return density.map((contour) => ({ value: contour.value, color: color(contour.value), path: path(contour) ?? "" }));
}
