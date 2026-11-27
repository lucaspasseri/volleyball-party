import "server-only";
import { getGuest } from "@/lib/auth/server";
import { queryValue } from "@/lib/db";
import { spatialReportSchema, type SpatialReport } from "./contract";
import type { SpatialFilters } from "./filters";

type SpatialAccess =
  | { status: "signed-out" | "forbidden" }
  | { status: "ready"; report: SpatialReport | null };

export async function getSpatialReport(filters: SpatialFilters | null): Promise<SpatialAccess> {
  const guest = await getGuest();
  if (!guest) return { status: "signed-out" };
  if (!filters) {
    const allowed = await queryValue("select pesca.is_organizer($1) as value", [guest.id]);
    return allowed === true ? { status: "ready", report: null } : { status: "forbidden" };
  }
  const data = await queryValue(
    "select pesca.analytics_spatial_report($1, $2::date, $3::date, $4, $5, $6, $7, $8) as value",
    [guest.id, filters.from, filters.to, filters.scene, filters.event, filters.collection, filters.sticker, filters.zone],
  );
  const report = spatialReportSchema.nullable().parse(data);
  return report ? { status: "ready", report } : { status: "forbidden" };
}
