import { z } from "zod";
import { invitationSections } from "../events";

export const reportZone = "America/Sao_Paulo";
export const sectionLabels = {
  inicio: "Início",
  quando: "Quando",
  onde: "Onde",
  como: "Como",
  presenca: "Presença",
  expectativas: "Expectativas",
} satisfies Record<(typeof invitationSections)[number], string>;

const grains = ["day", "hour"] as const;
export const reportDate = z.iso.date().refine((value) => value >= "2000-01-01" && value <= "9999-12-30");
const millisecondsPerDay = 86_400_000;
const localDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: reportZone, year: "numeric", month: "2-digit", day: "2-digit",
});

const reportFilters = z.object({
  from: reportDate,
  to: reportDate,
  grain: z.enum(grains),
  section: z.enum(invitationSections).nullable(),
});
export type ReportFilters = z.infer<typeof reportFilters>;
export type ReportSearchParams = Record<string, string | string[] | undefined>;

export function recentDates(days: number, now = new Date()) {
  const to = localDate.format(now);
  const from = new Date(Date.parse(to) - (days - 1) * millisecondsPerDay).toISOString().slice(0, 10);
  return { from, to };
}

export function readReportFilters(params: ReportSearchParams, now = new Date()) {
  const defaults = recentDates(7, now);
  const input = {
    from: params.de ?? defaults.from,
    to: params.ate ?? defaults.to,
    grain: params.intervalo ?? "day",
    section: params.secao === "" ? null : (params.secao ?? null),
  };
  const parsed = reportFilters.safeParse(input);
  const fields = {
    from: reportDate.safeParse(input.from).data ?? defaults.from,
    to: reportDate.safeParse(input.to).data ?? defaults.to,
    grain: z.enum(grains).safeParse(input.grain).data ?? "day",
    section: z.enum(invitationSections).safeParse(input.section).data ?? null,
  };
  if (!parsed.success) return { fields, filters: null, error: "Confira as datas e as opções do filtro." };

  const { from, to, grain } = parsed.data;
  const days = (Date.parse(to) - Date.parse(from)) / millisecondsPerDay + 1;
  if (days < 1) return { fields, filters: null, error: "A data final precisa ser igual ou posterior à inicial." };
  if (grain === "hour" && days > 7)
    return { fields, filters: null, error: "Escolha até 7 dias para ver os dados por hora." };
  if (days > 366) return { fields, filters: null, error: "Escolha um período de até 366 dias." };
  return { fields, filters: parsed.data, error: null };
}

export function reportHref(filters: ReportFilters) {
  const params = new URLSearchParams({
    de: filters.from,
    ate: filters.to,
    intervalo: filters.grain,
    secao: filters.section ?? "",
  });
  return `/admin/analytics?${params}`;
}
