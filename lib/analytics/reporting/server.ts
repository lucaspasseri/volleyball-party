import "server-only";
import { getGuest } from "@/lib/auth/server";
import { queryValue } from "@/lib/db";
import { analyticsReportSchema, type AnalyticsReport } from "./contract";
import type { ReportFilters } from "./filters";

type ReportAccess =
  | { status: "signed-out" | "forbidden" }
  | { status: "ready"; report: AnalyticsReport | null };

export async function getAnalyticsReport(filters: ReportFilters | null): Promise<ReportAccess> {
  const guest = await getGuest();
  if (!guest) return { status: "signed-out" };
  if (!filters) {
    const allowed = await queryValue("select pesca.is_organizer($1) as value", [guest.id]);
    return allowed === true ? { status: "ready", report: null } : { status: "forbidden" };
  }
  const data = await queryValue(
    "select pesca.analytics_report($1, $2::date, $3::date, $4, $5) as value",
    [guest.id, filters.from, filters.to, filters.grain, filters.section],
  );
  const report = analyticsReportSchema.nullable().parse(data);
  return report ? { status: "ready", report } : { status: "forbidden" };
}
