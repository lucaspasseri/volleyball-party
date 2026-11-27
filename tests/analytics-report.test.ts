import assert from "node:assert/strict";
import test from "node:test";
import { readReportFilters, recentDates, reportHref } from "../lib/analytics/reporting/filters";
import { calculateMetrics, overviewCards } from "../lib/analytics/reporting/metrics";
import { prepareChart } from "../lib/analytics/reporting/chart-data";
import type { AnalyticsReport } from "../lib/analytics/reporting/contract";

const report: AnalyticsReport = {
  overview: { events: 19, visitors: 5, sessions: 6, returning: 1, converted: 2, conversionVisitors: 5, sampled: 2, seconds: 31, savedRsvps: 6 },
  guestList: {
    exposed: 4, revealed: 3, exposedAndRevealed: 2, repeatedReveals: 1, revealedConverted: 2, unrevealedConverted: 0,
    before: 1, after: 1, tied: 0, paired: 2, meanSeconds: 30,
  },
  playground: { visitors: 2, interactors: 2, participants: 1, collections: [], stickers: [] },
  sections: [],
  eventCounts: { page_viewed: 4, rsvp_completed: 3 },
  buckets: [
    { instant: "2026-11-10T03:00:00Z", visitors: 2, sessions: 2, playgroundInteractors: 1, eventCounts: { page_viewed: 4 } },
    { instant: "2026-11-11T03:00:00Z", visitors: 0, sessions: 0, playgroundInteractors: 0, eventCounts: {} },
  ],
};

test("metric formulas use visitor intersections and sampled sessions as denominators", () => {
  const metrics = calculateMetrics(report);
  assert.equal(metrics.rsvpRate, 2 / 5);
  assert.equal(metrics.listRate, 2 / 4);
  assert.equal(metrics.playgroundRate, 1 / 2);
  assert.equal(metrics.activeSeconds, 31 / 2);
  assert.equal(metrics.unrevealed, 2);
  assert.equal(metrics.revealedConversion, 2 / 3);
  assert.equal(metrics.unrevealedConversion, 0);
  assert.equal(overviewCards(report, metrics).find(({ label }) => label === "RSVPs rastreados")?.value, "3");
  assert.equal(overviewCards(report, metrics).find(({ label }) => label === "Tempo ativo médio")?.value, "16 s");
});

test("an absent sample produces unavailable rates and durations", () => {
  const empty = structuredClone(report);
  Object.assign(empty.overview, { visitors: 0, conversionVisitors: 0, sampled: 0, converted: 0, seconds: 0, events: 0 });
  Object.assign(empty.guestList, { exposed: 0, revealed: 0, exposedAndRevealed: 0 });
  Object.assign(empty.playground, { visitors: 0, participants: 0 });
  const metrics = calculateMetrics(empty);
  assert.equal(metrics.rsvpRate, null);
  assert.equal(metrics.listRate, null);
  assert.equal(metrics.playgroundRate, null);
  assert.equal(metrics.activeSeconds, null);
  assert.equal(metrics.revealedConversion, null);
  assert.equal(metrics.unrevealedConversion, null);
});

test("defaults use the São Paulo date and presets include both end dates", () => {
  const before = new Date("2026-11-12T02:59:59Z");
  const after = new Date("2026-11-12T03:00:00Z");
  assert.deepEqual(readReportFilters({}, before).filters, { from: "2026-11-05", to: "2026-11-11", grain: "day", section: null });
  assert.deepEqual(recentDates(7, after), { from: "2026-11-06", to: "2026-11-12" });
  assert.deepEqual(recentDates(30, after), { from: "2026-10-14", to: "2026-11-12" });
});

test("date filters validate periods and round-trip through search parameters", () => {
  assert.equal(readReportFilters({ de: "2026-02-29" }).filters, null);
  assert.equal(readReportFilters({ de: ["2026-11-01", "2026-11-02"] }).filters, null);
  assert.equal(readReportFilters({ de: "2026-11-12", ate: "2026-11-11" }).filters, null);
  assert.equal(readReportFilters({ de: "2026-11-11", ate: "2027-11-12" }).filters, null);
  assert.equal(readReportFilters({ de: "2026-11-11", ate: "2026-11-18", intervalo: "hour" }).filters, null);
  assert.equal(readReportFilters({ secao: "unknown" }).filters, null);
  const filters = { from: "2026-11-11", to: "2026-11-17", grain: "hour", section: "presenca" } as const;
  const url = new URL(reportHref(filters), "http://localhost");
  assert.deepEqual(readReportFilters(Object.fromEntries(url.searchParams)).filters, filters);
});

test("chart prep zero-fills absent event categories and disambiguates a repeated local hour", () => {
  const data = prepareChart(report, "day");
  assert.deepEqual(data.series[0].values, [4, 0]);
  assert.deepEqual(data.series.find(({ id }) => id === "visitors")?.values, [2, 0]);
  assert.deepEqual(data.buckets.map(({ short }) => short), ["10/11", "11/11"]);
  const historical = structuredClone(report);
  historical.buckets[0].instant = "2019-02-17T01:00:00Z";
  historical.buckets[1].instant = "2019-02-17T02:00:00Z";
  const [first, second] = prepareChart(historical, "hour").buckets;
  assert.match(first.full, /23:00.*(?:GMT|UTC)-2/);
  assert.match(second.full, /23:00.*(?:GMT|UTC)-3/);
});
