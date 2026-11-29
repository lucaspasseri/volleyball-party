import type { buildBehavioralReport } from "../behavioral/report";
import type { AnalyticsReport } from "../reporting/contract";
import { reportEventNames } from "../reporting/contract";
import { recentDates } from "../reporting/filters";
import { calculateMetrics } from "../reporting/metrics";
import type { SpatialReport } from "../spatial/contract";
import type { DailyRow, StudioParams } from "./contract";
import type { CsvCell as Cell, CsvTable as Table } from "../../csv";
import { metricCells } from "./serialization";

type Summary = Readonly<Record<string, Cell>>;
export type NamedTable = Table & { id: string; label: string };
export type ArtifactData = {
  status: string;
  summary: Summary;
  tables: NamedTable[];
};

function table(id: string, label: string, columns: string[], rows: Cell[][]): NamedTable {
  return { id, label, columns, rows };
}

const dailyColumns = ["date", "events", "visitors", "sessions", "playground_interactors", ...reportEventNames.options];
function dailyTable(rows: DailyRow[]) {
  return table("daily", "Atividade diária", dailyColumns, rows.map(row => [
    row.date, row.events, row.visitors, row.sessions, row.playgroundInteractors,
    ...reportEventNames.options.map(name => row.eventCounts[name] ?? 0),
  ]));
}

export function dailyArtifact(rows: DailyRow[]): ArtifactData {
  return { status: rows.length ? "ready" : "empty", summary: {}, tables: [dailyTable(rows)] };
}

export function overviewArtifact(report: AnalyticsReport, target: StudioParams["target"]): ArtifactData {
  const { overview, sections, playground, eventCounts } = report;
  const sectionTable = table("sections", "Seções", ["section", "exposed", "clicks", "click_sessions",
    "eligible_clicks", "attributed_clicks", "engaged", "exposed_and_engaged"],
  sections.toSorted((a, b) => b.exposed - a.exposed || a.section.localeCompare(b.section)).map(row => [
    row.section, row.exposed, row.clicks, row.clickSessions, row.eligible, row.reached, row.engaged, row.exposedAndEngaged,
  ]));
  const status = overview.events ? "ready" : "empty";
  if (target === "sections") return { status, summary: {}, tables: [sectionTable] };
  const metrics = calculateMetrics(report);
  const summary = {
    visitors: overview.visitors, sessions: overview.sessions, events: overview.events,
    active_seconds: overview.seconds, sampled_sessions: overview.sampled,
    mean_active_seconds: metrics.activeSeconds,
    playground_visitors: playground.visitors, playground_interactors: playground.interactors,
    playground_participants: playground.participants,
    playground_participation_rate: metrics.playgroundRate,
    tracked_rsvp_completions: eventCounts.rsvp_completed ?? 0, eligible_visitors: overview.conversionVisitors,
    converted_visitors: overview.converted, visitor_conversion_rate: metrics.rsvpRate,
  };
  if (target === "lifecycle") {
    const days = report.buckets.map(bucket => ({
      ...bucket, date: recentDates(1, new Date(bucket.instant)).to,
      events: Object.values(bucket.eventCounts).reduce((sum, n) => sum + n, 0),
    }));
    const half = Math.floor(days.length / 2);
    const tables = [dailyTable(days)];
    if (half) {
      const windows = [days.slice(0, half), days.slice(-half)];
      tables.push(table("comparison", "Comparação entre o início e o fim",
        ["window", "from", "to", "events", "tracked_rsvp_completions"],
        windows.map((window, index) => [index === 0 ? "first" : "last", window[0].date, window.at(-1)!.date,
          window.reduce((total, day) => total + day.events, 0),
          window.reduce((total, day) => total + (day.eventCounts.rsvp_completed ?? 0), 0)])));
    }
    return { status, summary, tables };
  }
  return {
    status, summary,
    tables: [sectionTable, table("interactions", "Tipos de evento", ["event_type", "events"],
      reportEventNames.options.map(name => [name, eventCounts[name] ?? 0]))],
  };
}

export function conversionArtifact(report: ReturnType<typeof buildBehavioralReport>, target: StudioParams["target"]): ArtifactData {
  const funnel = report.status === "ok" ? report.funnels.find(row => row.id === "rsvp") : undefined;
  const steps = table("funnel", "Funil de RSVP", [
    "step", "label", "reached", "reached_state", "step_rate", "step_rate_state",
    "dropoff", "dropoff_state", "dropoff_rate", "dropoff_rate_state",
  ], funnel?.steps.map((step, index) => [
    index + 1, step.label, ...metricCells(step.count), ...metricCells(step.rate),
    ...metricCells(step.dropoff), ...metricCells(step.dropRate),
  ]) ?? []);
  if (report.status !== "ok" || !funnel || target === "funnel") {
    return { status: report.status === "ok" ? "ready" : report.status, summary: {}, tables: [steps] };
  }
  const [eligible, eligibleState] = metricCells(report.overview.conversionEligible);
  const [converted, convertedState] = metricCells(report.overview.converted);
  const [conversionRate, conversionRateState] = metricCells(report.overview.conversionRate);
  const [funnelConversion, funnelState] = metricCells(funnel.conversion);
  const [open, openState] = metricCells(funnel.open);
  return {
    status: "ready",
    summary: {
      eligible_sessions: eligible, eligible_sessions_state: eligibleState, converted_sessions: converted,
      converted_sessions_state: convertedState, session_conversion_rate: conversionRate,
      session_conversion_rate_state: conversionRateState, closed_funnel_conversion: funnelConversion,
      closed_funnel_conversion_state: funnelState, open_funnel_entries: open, open_funnel_entries_state: openState,
    },
    tables: [steps],
  };
}

export function spatialArtifact(report: SpatialReport, params: StudioParams): ArtifactData {
  const cells = table("cells", "Células da grade", ["layout", "layer", "row", "column", "interactions"],
    report.cells.filter(cell => !params.layer || params.layer === cell.layer)
      .toSorted((a, b) => a.layer.localeCompare(b.layer) || a.row - b.row || a.col - b.col)
      .map(cell => [params.scene, cell.layer, cell.row, cell.col, cell.total]));
  if (params.target === "cells") return { status: report.status, summary: {}, tables: [cells] };
  return {
    status: report.status,
    summary: {
      layout: params.scene, visitors: report.visitors, sessions: report.sessions, interactions: report.interactions,
      columns: report.grid.columns, rows: report.grid.rows, ...report.totals,
    },
    tables: [
      table("regions", "Atividade por região", ["zone", "event_type", "interactions"],
        report.zoneCounts.toSorted((a, b) => b.total - a.total || a.zone.localeCompare(b.zone) || a.name.localeCompare(b.name))
          .map(row => [row.zone, row.name, row.total])),
      table("stickers", "Figurinhas", ["sticker", "interactions"], report.stickers.map(row => [row.key, row.total])),
      table("collections", "Coleções", ["collection", "interactions"], report.collections.map(row => [row.key, row.total])),
      cells,
    ],
  };
}
