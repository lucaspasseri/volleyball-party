import "server-only";
import { z } from "zod";
import { getGuest } from "@/lib/auth/server";
import { queryAnalyticsValue } from "@/lib/db";
import { readBehavioralFilters } from "../behavioral/filters";
import { buildBehavioralReport } from "../behavioral/report";
import { behavioralSource } from "../behavioral/source";
import { sessionIdleMs } from "../identity";
import { observeReport } from "../report-observation";
import { prepareChart } from "../reporting/chart-data";
import { analyticsReportSchema } from "../reporting/contract";
import { reportZone } from "../reporting/filters";
import { spatialReportSchema } from "../spatial/contract";
import { datasetVersion, metricVersion } from "./catalog";
import { conversionArtifact, dailyArtifact, overviewArtifact, spatialArtifact, type ArtifactData } from "./artifacts";
import { appliedFilters, dailyExport, dailyPending, dataState, studioStatus, type StudioParams } from "./contract";
import { contentHash } from "./serialization";

type Query = typeof queryAnalyticsValue;
const liveSnapshot = z.object({ source: dataState, data: z.unknown() }).nullable();
// Each live SQL report and its metadata are read in the same PostgreSQL statement snapshot.
const snapshot = (projection: string) => `select case when pesca.is_organizer($1) then jsonb_build_object(
  'source', pesca.analytics_data_state($1), 'data', ${projection}) end as value`;

export function getStudioStatus() {
  return observeReport("data-studio", async query => {
    const guest = await getGuest();
    if (!guest) return { status: "signed-out" as const };
    const data = studioStatus.nullable().parse(await query("select pesca.analytics_data_studio($1) as value", [guest.id]));
    return data ? { status: "ready" as const, actor: guest.id, data } : { status: "forbidden" as const };
  });
}

export function exportForOrganizer(readParams: () => StudioParams | null) {
  return observeReport("data-export", async query => {
    const guest = await getGuest();
    if (!guest) return { status: "signed-out" as const };
    if (await query("select pesca.is_organizer($1) as value", [guest.id]) !== true) return { status: "forbidden" as const };
    const params = readParams();
    if (!params) return { status: "invalid" as const };
    return loadArtifact(query, guest.id, params);
  });
}

export function previewArtifact(actor: string, params: StudioParams) {
  return observeReport("data-export", query => loadArtifact(query, actor, params));
}

async function loadArtifact(query: Query, actor: string, params: StudioParams) {
  const { target, from, to } = params;
  const base = [actor, from, to];
  let source: z.infer<typeof dataState>;
  let data: ArtifactData;
  let chart: ReturnType<typeof prepareChart> | undefined;
  let behavioralCutoff: string | null = null;
  let idleMs: number | null = null;
  if (target === "daily") {
    const result = z.union([dailyExport, dailyPending]).nullable().parse(await query(
      "select pesca.analytics_daily_export($1, $2::date, $3::date) as value", base,
    ));
    if (!result) return { status: "forbidden" as const };
    if (result.status === "pending") return { status: "pending" as const };
    source = result;
    data = dailyArtifact(result.rows);
  } else if (target === "conversion" || target === "funnel") {
    const filters = readBehavioralFilters({ de: from, ate: to, unidade: params.unit }).fields;
    const result = liveSnapshot.parse(await query(snapshot("pesca.analytics_behavioral_source_v2($1, $2::date, $3::date, $4, 'day')"),
      [...base, filters.hours]));
    if (!result) return { status: "forbidden" as const };
    const decoded = behavioralSource.parse(result.data);
    if (decoded.status === "too_large") return { status: "too-large" as const };
    source = result.source;
    idleMs = sessionIdleMs(process.env.NEXT_PUBLIC_ANALYTICS_SESSION_IDLE_MINUTES);
    behavioralCutoff = new Date(decoded.cutoff).toISOString();
    data = conversionArtifact(buildBehavioralReport(decoded, filters, idleMs), target);
  } else if (target === "spatial" || target === "cells") {
    const result = liveSnapshot.parse(await query(snapshot("pesca.analytics_spatial_report($1, $2::date, $3::date, $4, null, null, null, null)"),
      [...base, params.scene]));
    if (!result) return { status: "forbidden" as const };
    source = result.source;
    data = spatialArtifact(spatialReportSchema.parse(result.data), params);
  } else {
    const result = liveSnapshot.parse(await query(snapshot("pesca.analytics_report($1, $2::date, $3::date, 'day', $4)"),
      [...base, params.section]));
    if (!result) return { status: "forbidden" as const };
    const report = analyticsReportSchema.parse(result.data);
    if (target === "lifecycle" && report.overview.events) chart = prepareChart(report, "day");
    source = result.source;
    data = overviewArtifact(report, target);
  }
  const parameters = { target, from, to, timezone: reportZone, filters: appliedFilters(params) };
  const schemaVersion = datasetVersion;
  const metadata = {
    ...parameters, event: source.event, schemaVersion, metricVersion, generatedAt: new Date().toISOString(),
    observedAt: source.observedAt, latestReceipt: source.latestReceipt,
    publicationCheckpoint: source.checkpoint, publishedAt: source.publishedAt,
    limitations: target === "daily" || target === "lifecycle"
      ? ["Visitors and sessions are distinct within each bucket. Recompute period totals at period grain."]
      : target === "conversion" || target === "funnel"
        ? ["Observed, consented attribution only. Missing delivery and small-cohort suppression affect coverage."]
        : target === "spatial" || target === "cells"
          ? ["Layout-specific grid with small-cohort suppression. Latest cells require a retained placement key."]
          : ["Observed, consented activity only. Section counts use the overview report cohort and attribution rules."],
    sourceVersion: target === "daily" ? "analytics_daily/2"
      : target === "conversion" || target === "funnel" ? "analytics_behavioral_source_v2"
      : target === "spatial" || target === "cells" ? "analytics_spatial_report"
      : "analytics_report/020",
    snapshot: target === "daily" ? "published" : "live",
    behavioralCutoff, idleMs,
    rowCount: data.tables.reduce((total, table) => total + table.rows.length, 0),
    contentSha256: contentHash({ parameters, event: source.event, schemaVersion, metricVersion, data }),
  };
  return { status: "ready" as const, artifact: { metadata, ...data }, chart };
}

export type Artifact = Extract<Awaited<ReturnType<typeof loadArtifact>>, { status: "ready" }>["artifact"];
