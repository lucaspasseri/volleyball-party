"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { ANALYTICS_PREFERENCE_COOKIE } from "@/lib/analytics/identity";
import { analyticsError, analyticsLog, analyticsRequestId } from "@/lib/analytics/operations";
import { rsvpAnalyticsAttribution } from "@/lib/analytics/rsvp";
import { getGuest } from "@/lib/auth/server";
import { queryEventValue, StaleEventError } from "@/lib/db";
import { z } from "zod";
import { persistRsvp } from "@/lib/rsvp-mutation";
import type { MutationResult } from "@/lib/rsvp";

export async function saveRsvp(
  eventId: unknown,
  input: unknown,
  analyticsIdentity?: unknown,
): Promise<MutationResult> {
  const event = z.uuid().safeParse(eventId);
  if (!event.success) return { ok: false, message: "Abra novamente o convite para responder." };
  const result = await persistRsvp(input, {
    user: getGuest,
    save: async (actor, data, code) => {
      const startedAt = performance.now();
      const requestId = analyticsRequestId();
      const attribution = rsvpAnalyticsAttribution(
        (await cookies()).get(ANALYTICS_PREFERENCE_COOKIE)?.value,
        analyticsIdentity,
        process.env.ANALYTICS_RSVP_SECRET,
      );
      const saveWithoutAttribution = async () => {
        try {
          return await queryEventValue(event.data, "select pesca.save_rsvp($1, $2::jsonb, $3) as value", [actor, data, code], true);
        } catch (error) {
          if (error instanceof StaleEventError) return { ok: false, code: "stale_event" };
          throw error;
        }
      };
      if (attribution.status !== "ready") {
        if (attribution.status === "missing_configuration") {
          analyticsLog({ operation: "analytics.rsvp", outcome: attribution.status }, requestId, startedAt);
        }
        return saveWithoutAttribution();
      }
      let saved: unknown;
      try {
        saved = await queryEventValue(
          event.data,
          "select pesca.save_rsvp_with_analytics($1, $2::jsonb, $3, $4, $5, $6) as value",
          [actor, data, code, attribution.identity.visitorId, attribution.identity.sessionId, attribution.secret], true,
        );
      } catch (error) {
        if (error instanceof StaleEventError) return { ok: false, code: "stale_event" };
        if (analyticsError(error) !== "database_configuration") throw error;
        // A PostgreSQL configuration error rolls back the statement. Keep RSVP
        // available during schema rollout, without replaying ambiguous writes.
        analyticsLog({ operation: "analytics.rsvp", outcome: "missing_configuration" }, requestId, startedAt);
        return saveWithoutAttribution();
      }
      if (typeof saved === "object" && saved !== null && "analytics_status" in saved) {
        const outcome = saved.analytics_status;
        if (outcome === "inserted" || outcome === "duplicate" || outcome === "analytics_write") {
          analyticsLog({ operation: "analytics.rsvp", outcome }, requestId, startedAt);
        }
      }
      return saved;
    },
  });
  if (result.ok) {
    revalidatePath("/");
    revalidatePath("/organizador");
  }
  return result;
}
