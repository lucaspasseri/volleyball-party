import "server-only";
import { getGuest } from "@/lib/auth/server";
import type { queryAnalyticsValue } from "@/lib/db";
import { observeReport } from "../report-observation";
import { spatialReportSchema, type SpatialReport } from "./contract";
import type { SpatialFilters } from "./filters";

type SpatialAccess =
  | { status: "signed-out" | "forbidden" }
  | { status: "ready"; report: SpatialReport; queriedAt: string }
  | { status: "ready"; report: null; queriedAt?: never };

export function getSpatialReport(filters: SpatialFilters | null): Promise<SpatialAccess> {
  return observeReport("spatial", query => loadReport(filters, query));
}

async function loadReport(filters: SpatialFilters | null, query: typeof queryAnalyticsValue): Promise<SpatialAccess> {
  const guest = await getGuest();
  if (!guest) return { status: "signed-out" };
  if (!filters) {
    const allowed = await query("select pesca.is_organizer($1) as value", [guest.id]);
    return allowed === true ? { status: "ready", report: null } : { status: "forbidden" };
  }
  const data = await query(
    "select pesca.analytics_spatial_report($1, $2::date, $3::date, $4, $5, $6, $7, $8) as value",
    [guest.id, filters.from, filters.to, filters.scene, filters.event, filters.collection, filters.sticker, filters.zone],
  );
  const report = spatialReportSchema.nullable().parse(data);
  return report ? { status: "ready", report, queriedAt: new Date().toISOString() } : { status: "forbidden" };
}
