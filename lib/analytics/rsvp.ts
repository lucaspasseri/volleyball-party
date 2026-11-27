import { analyticsIdentitySchema } from "./events";
import { parsePreference } from "./identity";

export function rsvpAnalyticsAttribution(preference: string | undefined, identity: unknown, secret: string | undefined) {
  if (parsePreference(preference) !== "allow") return { status: "disabled" } as const;
  const parsed = analyticsIdentitySchema.safeParse(identity);
  if (!parsed.success) return { status: "disabled" } as const;
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) return { status: "missing_configuration" } as const;
  return { status: "ready", identity: parsed.data, secret } as const;
}
