import type { AnalyticsDevice } from "./events";

// Only the category is persisted. Ambiguous or missing user agents stay unknown.
export function coarseAnalyticsDevice(userAgent: string | null): AnalyticsDevice {
  if (!userAgent) return "unknown";
  if (/ipad|tablet|silk/i.test(userAgent) || (/android/i.test(userAgent) && !/mobile/i.test(userAgent))) return "tablet";
  if (/mobile|iphone|ipod|windows phone/i.test(userAgent)) return "mobile";
  if (/windows nt|macintosh|x11|cros|linux/i.test(userAgent)) return "desktop";
  return "unknown";
}
