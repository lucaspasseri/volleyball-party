import { z } from "zod";
import { analyticsIdentitySchema } from "./events";

export const ANALYTICS_PREFERENCE_COOKIE = "pesca_analytics_v1";
export const ANALYTICS_IDENTITY_KEY = "pesca_analytics_identity_v1";
export const ANALYTICS_PREFERENCE_SECONDS = 365 * 24 * 60 * 60;
export const VISITOR_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;

export type AnalyticsPreference = "allow" | "deny";

export function parsePreference(value: string | undefined): AnalyticsPreference | null {
  return value === "allow" || value === "deny" ? value : null;
}

export function sessionIdleMs(value: string | undefined) {
  const minutes = Number(value);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440
    ? minutes * MINUTE_MS
    : 30 * MINUTE_MS;
}

const storedIdentitySchema = analyticsIdentitySchema.extend({
  eventId: z.uuid().optional(),
  visitorCreatedAt: z.number().int().nonnegative(),
  lastActivityAt: z.number().int().nonnegative(),
});
type StoredIdentity = z.infer<typeof storedIdentitySchema>;

export function parseStoredIdentity(raw: string | null): StoredIdentity | undefined {
  return raw === null ? undefined : storedIdentitySchema.safeParse(JSON.parse(raw)).data;
}

export function renewIdentity(
  stored: unknown,
  now: number,
  idleMs: number,
  createId: () => string,
): StoredIdentity {
  const parsed = storedIdentitySchema.safeParse(stored);
  const previous = parsed.data;
  if (
    !previous ||
    previous.visitorCreatedAt > previous.lastActivityAt ||
    previous.lastActivityAt > now ||
    now - previous.visitorCreatedAt >= VISITOR_LIFETIME_MS
  ) {
    return {
      visitorId: createId(),
      sessionId: createId(),
      visitorCreatedAt: now,
      lastActivityAt: now,
    };
  }
  return {
    ...previous,
    sessionId:
      now - previous.lastActivityAt >= idleMs ? createId() : previous.sessionId,
    lastActivityAt: now,
  };
}
