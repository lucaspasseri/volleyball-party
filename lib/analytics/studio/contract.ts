import { z } from "zod";
import { invitationSections } from "../events";
import { reportEventNames } from "../reporting/contract";
import { recentDates, reportDate, type ReportSearchParams } from "../reporting/filters";
import { spatialLayer } from "../spatial/contract";
import { spatialScenes } from "../spatial/filters";
import { datasets, templates } from "./catalog";

export type StudioTarget = keyof typeof datasets | keyof typeof templates;
const target = z.enum(Object.keys({ ...datasets, ...templates }) as StudioTarget[]);
const format = z.enum(["csv", "json"]);
const unit = z.enum(["session", "visitor"]);
const layouts = Object.keys(spatialScenes) as (keyof typeof spatialScenes)[];
const scene = z.enum(layouts);
const fields = z.object({
  modelo: target, de: reportDate, ate: reportDate,
  formato: format.optional(), secao: z.union([z.enum(invitationSections), z.literal("")]).optional(),
  unidade: unit.optional(), cena: scene.optional(),
  camada: z.union([spatialLayer, z.literal("")]).optional(),
}).strict();

export function datasetTarget(key: StudioTarget): key is keyof typeof datasets {
  return Object.hasOwn(datasets, key);
}

export function readStudioParams(input: ReportSearchParams, now = new Date()) {
  const parsed = fields.safeParse(input);
  if (!parsed.success) return null;
  const { modelo, de, ate, formato, secao, unidade, cena, camada } = parsed.data;
  const maxDays = datasetTarget(modelo) ? datasets[modelo].maxDays : templates[modelo].maxDays;
  const days = (Date.parse(ate) - Date.parse(de)) / 86_400_000 + 1;
  if (days < 1 || days > maxDays || ate > recentDates(1, now).to
    || (formato === "csv" && !datasetTarget(modelo))
    || (secao !== undefined && modelo !== "engagement" && modelo !== "sections")
    || (unidade !== undefined && modelo !== "conversion" && modelo !== "funnel")
    || (cena !== undefined && modelo !== "spatial" && modelo !== "cells")
    || (camada !== undefined && modelo !== "cells")) return null;
  return {
    target: modelo, from: de, to: ate, format: formato ?? "json", section: secao || null,
    unit: unidade ?? "session", scene: cena ?? layouts[0], layer: camada || null,
  };
}

export type StudioParams = NonNullable<ReturnType<typeof readStudioParams>>;

export function appliedFilters(params: StudioParams) {
  switch (params.target) {
    case "engagement":
    case "sections": return { section: params.section };
    case "conversion":
    case "funnel": return { unit: params.unit, funnelHours: 24 };
    case "spatial": return { layout: params.scene };
    case "cells": return { layout: params.scene, layer: params.layer };
    default: return {};
  }
}

const count = z.number().int().nonnegative();
const instant = z.iso.datetime({ offset: true });
export const dataState = z.object({
  event: z.object({ id: z.uuid(), name: z.string(), startsAt: instant, timezone: z.string(), revision: count }),
  observedAt: instant, latestReceipt: instant.nullable(), checkpoint: z.uuid().nullable(), publishedAt: instant.nullable(),
});
export const dailyExport = dataState.extend({
  status: z.literal("ready"),
  rows: z.array(z.object({
    date: reportDate, events: count, visitors: count, sessions: count, playgroundInteractors: count,
    eventCounts: z.partialRecord(reportEventNames, count),
  })).max(366),
});
export const dailyPending = dataState.extend({ status: z.literal("pending") });
export type DailyRow = z.infer<typeof dailyExport>["rows"][number];

export const studioStatus = dataState.extend({
  pendingDays: count, oldestPendingAt: instant.nullable(), publishedRows: count,
  runs: z.array(z.object({
    id: z.uuid(), version: count, mode: z.enum(["full", "incremental", "backfill"]),
    status: z.enum(["running", "published", "no_changes", "failed", "interrupted"]),
    started_at: instant, finished_at: instant.nullable(), duration_ms: z.number().nullable(),
    from_day: reportDate.nullable(), to_day: reportDate.nullable(), failure: z.string().nullable(),
    metrics: z.object({
      inputEvents: count, outputRows: count, affectedDays: count,
      fromDay: z.iso.date().nullable().optional(), toDay: z.iso.date().nullable().optional(),
      reconciliation: z.enum(["passed", "unchanged"]),
    }).nullable(),
  })).max(25),
});
export type StudioStatus = z.infer<typeof studioStatus>;
