import { createHash } from "node:crypto";
import type { Metric } from "../behavioral/privacy";

export type Cell = string | number | boolean | null;
export type Table = { columns: readonly string[]; rows: Cell[][] };

export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function contentHash(value: unknown) {
  return createHash("sha256").update(stableJson(value), "utf8").digest("hex");
}

export function metricCells(metric: Metric): [number | null, Metric["state"]] {
  return [metric.state === "ok" ? metric.value : null, metric.state];
}

function escapeCell(value: Cell) {
  if (value === null) return "";
  if (typeof value !== "string") return String(value);
  // Neutralize spreadsheet formulas including leading whitespace and control characters.
  const safe = /^[\s\u0000-\u001f]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function serializeCsv(table: Table) {
  return "\uFEFF" + [table.columns, ...table.rows].map(row => row.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}
