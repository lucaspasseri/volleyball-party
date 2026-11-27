import { z } from "zod";
import { spatialCollection, spatialEvent, spatialSticker, spatialZone } from "./filters";

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const position = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export type NormalizedPosition = z.infer<typeof position>;

export const spatialLayer = z.enum(["sticker_placed", "sticker_repositioned", "latest"]);
export type SpatialLayer = z.infer<typeof spatialLayer>;

export const spatialReportSchema = z.object({
  status: z.enum(["limited", "ready"]),
  visitors: count.nullable(),
  sessions: count.nullable(),
  interactions: count.nullable(),
  totals: z.record(spatialEvent, count.nullable()),
  grid: z.object({ columns: z.literal(24), rows: z.literal(16) }),
  zones: z.array(z.object({
    id: spatialZone,
    label: z.string(),
    rings: z.array(z.array(position).min(3)),
    anchor: position,
  })).max(10),
  cells: z.array(z.object({
    layer: spatialLayer,
    col: z.number().int().min(0).max(23),
    row: z.number().int().min(0).max(15),
    total: count,
  })).max(24 * 16 * spatialLayer.options.length),
  activity: z.array(z.object({ day: z.iso.date(), name: spatialEvent, total: count })).max(366 * spatialEvent.options.length),
  zoneCounts: z.array(z.object({ zone: spatialZone, name: spatialEvent, total: count })).max(10 * 2),
  transitions: z.array(z.object({ origin: spatialZone, destination: spatialZone, total: count })).max(10 * 10),
  stickers: z.array(z.object({ key: spatialSticker, total: count })).max(spatialSticker.options.length),
  collections: z.array(z.object({ key: spatialCollection, total: count })).max(spatialCollection.options.length),
});

export type SpatialReport = z.infer<typeof spatialReportSchema>;
