import { minimumVisitors } from "./config";

export type Metric =
  | { state: "ok"; value: number }
  | { state: "suppressed" | "missing" | "no_coverage" | "unavailable" };

export const value = (number: number): Metric => ({ state: "ok", value: number });
export const suppressed = { state: "suppressed" } as const;
export const missing = { state: "missing" } as const;
export const noCoverage = { state: "no_coverage" } as const;
export const unavailable = { state: "unavailable" } as const;
type Contributor = { visitor: string };

export function visitors(rows: readonly Contributor[]) {
  return new Set(rows.map(row => row.visitor)).size;
}

export function safeGroup(rows: readonly Contributor[]) {
  return rows.length === 0 || visitors(rows) >= minimumVisitors;
}

export function safeSplit<T extends Contributor>(base: readonly T[], subset: readonly T[]) {
  const included = new Set(subset);
  return safeGroup(subset) && safeGroup(base.filter(row => !included.has(row)));
}

export function groupCount<T extends Contributor>(base: readonly T[], subset: readonly T[], unique = false): Metric {
  return safeSplit(base, subset) ? value(unique ? visitors(subset) : subset.length) : suppressed;
}

export function ratio(numerator: Metric, denominator: Metric): Metric {
  if (numerator.state !== "ok") return numerator;
  if (denominator.state !== "ok") return denominator;
  return denominator.value > 0 ? value(numerator.value / denominator.value) : missing;
}

export function quantiles(values: number[]) {
  if (!values.length) return { mean: missing, median: missing };
  values.sort((a, b) => a - b);
  const middle = (values.length - 1) / 2;
  return {
    mean: value(values.reduce((sum, item) => sum + item, 0) / values.length),
    median: value((values[Math.floor(middle)] + values[Math.ceil(middle)]) / 2),
  };
}

export function protectedQuantiles<T extends Contributor>(
  rows: readonly T[], eligible: readonly T[], measure: (row: T) => number, protectZeroes = false,
) {
  const positive = protectZeroes ? eligible.filter(row => measure(row) > 0) : eligible;
  if (!safeSplit(rows, eligible) || !safeSplit(eligible, positive)) return { mean: suppressed, median: suppressed };
  return quantiles(eligible.map(measure));
}
