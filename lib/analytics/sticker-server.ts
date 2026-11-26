import "server-only";
import { z } from "zod";
import type { NextRequest } from "next/server";
import { ANALYTICS_PREFERENCE_COOKIE, parsePreference } from "./identity";
import { opaqueAnalyticsId } from "./opaque-id";

export function analyticsPlacementId(id: string) {
  return opaqueAnalyticsId("sticker_placement", id, process.env.ANALYTICS_RSVP_SECRET);
}

export function addStickerRemovalHeader(headers: Headers, request: NextRequest, result: unknown) {
  try {
    if (parsePreference(request.cookies.get(ANALYTICS_PREFERENCE_COOKIE)?.value) !== "allow") return;
    const metadata = z.object({ removedPlacement: z.uuid() }).safeParse(result);
    if (metadata.success) headers.set("X-Removed-Sticker", analyticsPlacementId(metadata.data.removedPlacement) ?? "personalized");
  } catch {
    // Photo changes succeed independently of analytics metadata.
  }
}
