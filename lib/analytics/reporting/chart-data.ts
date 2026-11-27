import { reportEventNames, type AnalyticsReport, type ReportEventName } from "./contract";
import { reportZone, type ReportFilters } from "./filters";
import { eventLabels } from "./metrics";

export type ChartData = {
  buckets: { short: string; full: string }[];
  series: { id: string; label: string; values: (number | null)[] }[];
};

export function prepareChart(report: AnalyticsReport, grain: ReportFilters["grain"]): ChartData {
  const hourly = grain === "hour";
  const short = new Intl.DateTimeFormat("pt-BR", hourly
    ? { timeZone: reportZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }
    : { timeZone: reportZone, day: "2-digit", month: "2-digit" });
  const full = new Intl.DateTimeFormat("pt-BR", hourly
    ? { timeZone: reportZone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset" }
    : { timeZone: reportZone, dateStyle: "long" });
  const { buckets } = report;
  const eventSeries = (name: ReportEventName) => ({
    id: name, label: eventLabels[name], values: buckets.map((bucket) => bucket.eventCounts[name] ?? 0),
  });
  const primary: ReportEventName[] = ["page_viewed", "rsvp_completed", "confirmation_list_revealed"];
  return {
    buckets: buckets.map(({ instant }) => ({
      short: short.format(new Date(instant)),
      full: full.format(new Date(instant)),
    })),
    series: [
      eventSeries("page_viewed"),
      { id: "visitors", label: "Visitantes únicos", values: buckets.map((bucket) => bucket.visitors) },
      { id: "sessions", label: "Sessões únicas", values: buckets.map((bucket) => bucket.sessions) },
      eventSeries("rsvp_completed"),
      eventSeries("confirmation_list_revealed"),
      { id: "playgroundInteractors", label: "Visitantes que interagiram na praia",
        values: buckets.map((bucket) => bucket.playgroundInteractors) },
      ...reportEventNames.options.filter((name) => !primary.includes(name) && (report.eventCounts[name] ?? 0) > 0)
        .map(eventSeries),
    ],
  };
}
