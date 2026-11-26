import { analyticsIdentitySchema, rsvpCompletedEventSchema, type RsvpCompletedEvent } from "./events";
import { parsePreference } from "./identity";
import { opaqueAnalyticsId } from "./opaque-id";

export function createRsvpCompletedEvent(
  preference: string | undefined,
  identity: unknown,
  rsvpId: string,
  occurredAt: Date,
  secret: string | undefined,
): RsvpCompletedEvent | null {
  if (parsePreference(preference) !== "allow") return null;
  const visitor = analyticsIdentitySchema.safeParse(identity);
  if (!visitor.success) return null;
  const id = opaqueAnalyticsId("rsvp_completed", rsvpId, secret);
  if (!id) return null;

  const parsed = rsvpCompletedEventSchema.safeParse({
    ...visitor.data,
    id,
    name: "rsvp_completed",
    pagePath: "/",
    section: "presenca",
    version: 1,
    occurredAt: occurredAt.toISOString(),
    properties: {},
  });
  return parsed.data ?? null;
}
