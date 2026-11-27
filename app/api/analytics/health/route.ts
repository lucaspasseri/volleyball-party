import { z } from "zod";
import { analyticsError, analyticsLog, analyticsRequestId } from "@/lib/analytics/operations";
import { getGuest } from "@/lib/auth/server";
import { queryAnalyticsValue } from "@/lib/db";
import { siteOrigin } from "@/lib/site-origin";

const probe = z.object({
  ingestionConfigured: z.boolean(),
  reportingReady: z.boolean(),
  lastPersistedAt: z.iso.datetime({ offset: true }).nullable(),
  lastPersistedOccurredAt: z.iso.datetime({ offset: true }).nullable(),
});

function ingestionOriginConfigured() {
  try {
    const configured = siteOrigin();
    return !process.env.CONTEXT || (Boolean(process.env.SITE_URL) && configured.startsWith("https://"));
  } catch {
    return false;
  }
}

export async function GET() {
  const requestId = analyticsRequestId();
  const startedAt = performance.now();
  const respond = (status: number, body: object) => Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Request-Id": requestId, "X-Robots-Tag": "noindex" },
  });
  try {
    const guest = await getGuest();
    if (!guest) return respond(401, { error: "unauthorized" });
    const allowed = await queryAnalyticsValue("select pesca.is_organizer($1) as value", [guest.id]);
    if (allowed !== true) return respond(403, { error: "forbidden" });

    try {
      const database = probe.nullable().parse(
        await queryAnalyticsValue("select pesca.analytics_health($1) as value", [guest.id]),
      );
      if (!database) return respond(403, { error: "forbidden" });
      const ingestionConfigured = database.ingestionConfigured && ingestionOriginConfigured();
      const ready = ingestionConfigured && database.reportingReady;
      analyticsLog({ operation: "analytics.health", outcome: ready ? "ok" : "unavailable" }, requestId, startedAt);
      return respond(ready ? 200 : 503, {
        database: "reachable",
        ingestion: ingestionConfigured ? "configured" : "unavailable",
        reporting: database.reportingReady ? "ready" : "unavailable",
        lastPersistedAt: database.lastPersistedAt,
        lastPersistedOccurredAt: database.lastPersistedOccurredAt,
        rsvpAttributionConfigured: /^[a-f0-9]{64}$/i.test(process.env.ANALYTICS_RSVP_SECRET ?? ""),
      });
    } catch (error) {
      analyticsLog({ operation: "analytics.health", outcome: "unavailable", error: analyticsError(error) }, requestId, startedAt);
      return respond(503, { database: "reachable", ingestion: "unknown", reporting: "unavailable" });
    }
  } catch (error) {
    analyticsLog({ operation: "analytics.health", outcome: "unavailable", error: analyticsError(error) }, requestId, startedAt);
    return respond(503, { error: "unavailable" });
  }
}
