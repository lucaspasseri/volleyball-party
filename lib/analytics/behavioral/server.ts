import "server-only";
import { getGuest } from "@/lib/auth/server";
import type { queryAnalyticsValue } from "@/lib/db";
import { observeReport } from "../report-observation";
import { sessionIdleMs } from "../identity";
import type { BehavioralFilters } from "./filters";
import { buildBehavioralReport } from "./report";
import { behavioralSource } from "./source";

export function getBehavioralReport(filters: BehavioralFilters | null) {
  return observeReport("behavioral", query => loadReport(filters, query));
}

async function loadReport(filters: BehavioralFilters | null, query: typeof queryAnalyticsValue) {
  const guest = await getGuest();
  if (!guest) return { status: "signed-out" as const };
  if (!filters) {
    const allowed = await query("select pesca.is_organizer($1) as value", [guest.id]);
    return allowed === true ? { status: "ready" as const, report: null } : { status: "forbidden" as const };
  }
  const data = await query(
    "select pesca.analytics_behavioral_source_v2($1, $2::date, $3::date, $4, $5) as value",
    [guest.id, filters.from, filters.to, filters.hours, filters.grain],
  );
  const source = behavioralSource.nullable().parse(data);
  if (!source) return { status: "forbidden" as const };
  return {
    status: "ready" as const,
    report: source.status === "too_large" ? source
      : buildBehavioralReport(source, filters, sessionIdleMs(process.env.NEXT_PUBLIC_ANALYTICS_SESSION_IDLE_MINUTES)),
  };
}
