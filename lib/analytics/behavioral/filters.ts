import { z } from "zod";
import { analyticsDevices } from "../events";
import { readReportFilters, recentDates, type ReportSearchParams } from "../reporting/filters";
import { behavioralPath, funnelHours, journeyDepths, maximumReportDays } from "./config";

export const segmentLabels = {
  all: "Todos",
  mobile: "Celular",
  desktop: "Computador",
  tablet: "Tablet",
  unknown: "Dispositivo desconhecido",
  first: "Primeira visita observada",
  returning: "Retorno observado",
  playground: "Usou as figurinhas",
  "no-playground": "Sem uso observado das figurinhas",
  list: "Viu a lista de presença",
  "no-list": "Sem visita observada à lista",
  details: "Viu os detalhes da festa",
  location: "Abriu o mapa",
  low: "Engajamento baixo",
  moderate: "Engajamento moderado",
  high: "Engajamento alto",
  started: "Iniciou a confirmação",
  completed: "Concluiu a resposta",
  attending: "Respondeu que vai",
  "no-completion": "Sem conclusão observada",
} as const;
export type Segment = keyof typeof segmentLabels;

const segment = z.enum(Object.keys(segmentLabels) as Segment[]);
const visitor = z.enum(["all", "first", "returning"]);
const unit = z.enum(["session", "visitor"]);
const device = z.enum(["all", ...analyticsDevices]);
const depth = z.union(journeyDepths.map(value => z.literal(String(value))));
const hours = z.union(funnelHours.map(value => z.literal(String(value))));

export function readBehavioralFilters(params: ReportSearchParams, now = new Date()) {
  const dates = readReportFilters({ de: params.de, ate: params.ate, intervalo: params.intervalo }, now);
  const fields = {
    from: dates.fields.from, to: dates.fields.to, grain: dates.fields.grain,
    device: device.parse("all"), visitor: visitor.parse("all"), unit: unit.parse("session"),
    segment: segment.parse("all"), compareA: segment.parse("playground"), compareB: segment.parse("no-playground"),
    depth: 5, hours: 24,
  };
  const extra = z.object({ device, visitor, unit, segment, compareA: segment, compareB: segment, depth, hours }).safeParse({
    device: params.dispositivo || "all", visitor: params.visitante || "all", unit: params.unidade || "session",
    segment: params.segmento || "all", compareA: params.grupoA || "playground", compareB: params.grupoB || "no-playground",
    depth: params.profundidade || "5", hours: params.janela || "24",
  });
  if (extra.success) Object.assign(fields, { ...extra.data, depth: Number(extra.data.depth), hours: Number(extra.data.hours) });
  const days = (Date.parse(fields.to) - Date.parse(fields.from)) / 86_400_000 + 1;
  const error = dates.error ?? (!extra.success ? "Confira as opções dos filtros." : days > maximumReportDays
    ? `Escolha um período de até ${maximumReportDays} dias.` : null);
  return { fields, filters: error ? null : fields, error };
}

export type BehavioralFilters = ReturnType<typeof readBehavioralFilters>["fields"];

export function behavioralHref(filters: BehavioralFilters) {
  return `${behavioralPath}?${new URLSearchParams({
    de: filters.from, ate: filters.to, intervalo: filters.grain, dispositivo: filters.device,
    visitante: filters.visitor, unidade: filters.unit, segmento: filters.segment,
    grupoA: filters.compareA, grupoB: filters.compareB,
    profundidade: String(filters.depth), janela: String(filters.hours),
  })}`;
}

export function periodForBucket(at: number, grain: BehavioralFilters["grain"]) {
  const date = recentDates(1, new Date(at)).to;
  return { from: date, to: date, grain };
}

export function definesRsvpOutcome(segment: Segment) {
  return segment === "started" || segment === "completed" || segment === "attending" || segment === "no-completion";
}
