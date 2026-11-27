import { ANALYTICS_BODY_BYTES, analyticsBatchSchema, type BrowserEvent } from "./events";
import { parsePreference } from "./identity";
import { analyticsError, analyticsRequestId } from "./operations";

type IngestionOutcome = "accepted" | "origin" | "consent_required" | "content_type" |
  "payload_too_large" | "invalid_events" | "invalid_timestamp" | "body_timeout" | "stale_event" | "rate_limit" | "unavailable";

export type IngestionObservation = {
  requestId: string;
  status: number;
  outcome: IngestionOutcome;
  batchSize: number | null;
  accepted: number;
  rejected: number | null;
  duplicates: number;
  maxDeliveryDelayMs?: number;
  persistenceMs?: number;
  error?: string;
};

type IngestionDependencies = {
  origin: () => string;
  preference: string | undefined;
  insert: (events: BrowserEvent[]) => Promise<number | null>;
  observe?: (result: IngestionObservation) => void;
  now?: () => number;
};

export const MAX_EVENT_AGE_MS = 60 * 60 * 1000;
export const MAX_EVENT_FUTURE_MS = 5 * 60 * 1000;

async function readJson(request: Request) {
  if (Number(request.headers.get("content-length")) > ANALYTICS_BODY_BYTES) {
    return { status: "payload_too_large" } as const;
  }
  if (!request.body) return { status: "invalid_events" } as const;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(ANALYTICS_BODY_BYTES);
  let offset = 0;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 3000);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (timedOut) return { status: "body_timeout" } as const;
      if (done) break;
      if (offset + value.length > bytes.length) {
        void reader.cancel().catch(() => {});
        return { status: "payload_too_large" } as const;
      }
      bytes.set(value, offset);
      offset += value.length;
    }
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, offset)));
    return { status: "ok", value } as const;
  } catch {
    return { status: "invalid_events" } as const;
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
}

export async function handleAnalyticsIngestion(
  request: Request,
  { origin, preference, insert, observe, now = Date.now }: IngestionDependencies,
) {
  const requestId = analyticsRequestId();
  const details: Pick<IngestionObservation, "batchSize" | "maxDeliveryDelayMs" | "persistenceMs" | "error"> = { batchSize: null };

  function respond(status: number, outcome: IngestionOutcome, accepted = 0) {
    const { batchSize } = details;
    const duplicates = outcome === "accepted" ? (batchSize ?? 0) - accepted : 0;
    const rejected = outcome === "accepted" || outcome === "rate_limit" || outcome === "unavailable"
      ? 0 : batchSize;
    observe?.({ requestId, status, outcome, accepted, rejected, duplicates, ...details });
    return Response.json(outcome === "accepted" ? { inserted: accepted, duplicates } : { error: outcome }, {
      status,
      headers: { "Cache-Control": "no-store", "X-Request-Id": requestId,
        ...(status === 429 ? { "Retry-After": "60" } : {}) },
    });
  }

  let expectedOrigin: string;
  try {
    expectedOrigin = origin();
  } catch {
    details.error = "site_configuration";
    return respond(503, "unavailable");
  }
  const fetchSite = request.headers.get("sec-fetch-site");
  if (request.headers.get("origin") !== expectedOrigin || (fetchSite && fetchSite !== "same-origin")) {
    return respond(403, "origin");
  }
  if (parsePreference(preference) !== "allow") return respond(403, "consent_required");
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") return respond(415, "content_type");

  const receivedAt = now();
  const body = await readJson(request);
  if (body.status === "payload_too_large") return respond(413, body.status);
  if (body.status === "body_timeout") return respond(408, body.status);
  if (body.status !== "ok") return respond(400, body.status);
  if (typeof body.value === "object" && body.value !== null && "events" in body.value && Array.isArray(body.value.events)) {
    details.batchSize = body.value.events.length;
  }
  const batch = analyticsBatchSchema.safeParse(body.value);
  if (!batch.success) return respond(400, "invalid_events");

  const delays = batch.data.events.map(({ occurredAt }) => receivedAt - Date.parse(occurredAt));
  if (delays.some(delay => delay > MAX_EVENT_AGE_MS || delay < -MAX_EVENT_FUTURE_MS)) {
    return respond(400, "invalid_timestamp");
  }
  details.maxDeliveryDelayMs = Math.max(...delays);
  const startedAt = performance.now();
  try {
    const inserted = await insert(batch.data.events);
    details.persistenceMs = Math.round(performance.now() - startedAt);
    if (inserted === -1) return respond(409, "stale_event");
    if (inserted === null) return respond(429, "rate_limit");
    if (!Number.isInteger(inserted) || inserted < 0 || inserted > batch.data.events.length) {
      details.error = "database_result";
      return respond(503, "unavailable");
    }
    return respond(200, "accepted", inserted);
  } catch (failure) {
    details.persistenceMs = Math.round(performance.now() - startedAt);
    details.error = analyticsError(failure);
    return respond(503, "unavailable");
  }
}
