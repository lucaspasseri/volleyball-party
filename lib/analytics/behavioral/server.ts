import "server-only";
import { getGuest } from "@/lib/auth/server";
import { queryValue } from "@/lib/db";
import { sessionIdleMs } from "../identity";
import type { BehavioralFilters } from "./filters";
import { buildBehavioralReport } from "./report";
import { behavioralSource } from "./source";

export async function getBehavioralReport(filters: BehavioralFilters | null) {
  const guest = await getGuest();
  if (!guest) return { status: "signed-out" as const };
  if (!filters) {
    const allowed = await queryValue("select pesca.is_organizer($1) as value", [guest.id]);
    return allowed === true ? { status: "ready" as const, report: null } : { status: "forbidden" as const };
  }
  const data = await queryValue(
    "select pesca.analytics_behavioral_source($1, $2::date, $3::date, $4, $5) as value",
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
