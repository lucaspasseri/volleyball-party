import type { NextRequest } from "next/server";
import { ANALYTICS_PREFERENCE_COOKIE } from "@/lib/analytics/identity";
import { coarseAnalyticsDevice } from "@/lib/analytics/device";
import { handleAnalyticsIngestion } from "@/lib/analytics/ingestion";
import { insertBrowserEvents } from "@/lib/analytics/persistence";
import { siteOrigin } from "@/lib/site-origin";

export function POST(request: NextRequest) {
  return handleAnalyticsIngestion(request, {
    origin: siteOrigin(),
    preference: request.cookies.get(ANALYTICS_PREFERENCE_COOKIE)?.value,
    insert: events => insertBrowserEvents(events, coarseAnalyticsDevice(request.headers.get("user-agent"))),
  });
}
