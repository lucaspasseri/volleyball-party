import type { ChartData } from "../reporting/chart-data";
import type { SpatialReport } from "./contract";
import { spatialEventLabels, type SpatialFilters } from "./filters";

const dayMs = 86_400_000;
const short = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit" });
const full = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", dateStyle: "long" });

export function spatialChart(activity: SpatialReport["activity"], filters: SpatialFilters): ChartData {
  const first = Date.parse(filters.from);
  const last = Date.parse(filters.to);
  const days = Array.from({ length: (last - first) / dayMs + 1 }, (_, index) => new Date(first + index * dayMs));
  const events = filters.event ? [filters.event] : [
    "sticker_placed", "sticker_repositioned", "sticker_selected", "sticker_removed",
  ] as const;
  const counts = new Map(activity.map(({ day, name, total }) => [`${day}:${name}`, total]));
  return {
    buckets: days.map((day) => ({ short: short.format(day), full: full.format(day) })),
    series: events.map((name) => ({
      id: name,
      label: spatialEventLabels[name],
      values: days.map((day) => counts.get(`${day.toISOString().slice(0, 10)}:${name}`) ?? null),
    })),
  };
}
