import { z } from "zod";
import type { NextRequest } from "next/server";
import { ANALYTICS_PREFERENCE_COOKIE } from "@/lib/analytics/identity";
import { coarseAnalyticsDevice } from "@/lib/analytics/device";
import { handleAnalyticsIngestion } from "@/lib/analytics/ingestion";
import { analyticsLog } from "@/lib/analytics/operations";
import { insertBrowserEvents } from "@/lib/analytics/persistence";
import { siteOrigin } from "@/lib/site-origin";

export function POST(request: NextRequest) {
  const event = z.uuid().safeParse(request.headers.get("x-event-id"));
  const startedAt = performance.now();
  return handleAnalyticsIngestion(request, {
    origin: siteOrigin,
    observe: ({ requestId, ...result }) => analyticsLog({ operation: "analytics.ingestion", ...result }, requestId, startedAt),
    preference: request.cookies.get(ANALYTICS_PREFERENCE_COOKIE)?.value,
    insert: events => event.success
      ? insertBrowserEvents(event.data, events, coarseAnalyticsDevice(request.headers.get("user-agent")))
      : Promise.resolve(-1),
  });
}
