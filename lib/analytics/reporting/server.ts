import "server-only";
import { getGuest } from "@/lib/auth/server";
import type { queryAnalyticsValue } from "@/lib/db";
import { observeReport } from "../report-observation";
import { analyticsReportSchema, type AnalyticsReport } from "./contract";
import type { ReportFilters } from "./filters";

type ReportAccess =
  | { status: "signed-out" | "forbidden" }
  | { status: "ready"; report: AnalyticsReport | null };

export function getAnalyticsReport(filters: ReportFilters | null): Promise<ReportAccess> {
  return observeReport("overview", query => loadReport(filters, query));
}

async function loadReport(filters: ReportFilters | null, query: typeof queryAnalyticsValue): Promise<ReportAccess> {
  const guest = await getGuest();
  if (!guest) return { status: "signed-out" };
  if (!filters) {
    const allowed = await query("select pesca.is_organizer($1) as value", [guest.id]);
    return allowed === true ? { status: "ready", report: null } : { status: "forbidden" };
  }
  const data = await query(
    "select pesca.analytics_report($1, $2::date, $3::date, $4, $5) as value",
    [guest.id, filters.from, filters.to, filters.grain, filters.section],
  );
  const report = analyticsReportSchema.nullable().parse(data);
  return report ? { status: "ready", report } : { status: "forbidden" };
}
