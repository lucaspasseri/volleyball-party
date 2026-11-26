import {
  ANALYTICS_BODY_BYTES,
  analyticsBatchSchema,
  type BrowserEvent,
} from "./events";
import { parsePreference } from "./identity";

type IngestionDependencies = {
  origin: string;
  preference: string | undefined;
  insert: (events: BrowserEvent[]) => Promise<number | null>;
  now?: () => number;
};

const MAX_AGE_MS = 60 * 60 * 1000;
const MAX_FUTURE_MS = 5 * 60 * 1000;

function respond(status: number, body: object, headers: Record<string, string> = {}) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

async function readJson(request: Request) {
  if (Number(request.headers.get("content-length")) > ANALYTICS_BODY_BYTES) {
    return { tooLarge: true } as const;
  }
  if (!request.body) return { value: undefined };
  const reader = request.body.getReader();
  const bytes = new Uint8Array(ANALYTICS_BODY_BYTES);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > bytes.length) {
        void reader.cancel().catch(() => {});
        return { tooLarge: true } as const;
      }
      bytes.set(value, offset);
      offset += value.length;
    }
    const json: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, offset)),
    );
    return { value: json };
  } catch {
    return { value: undefined };
  } finally {
    reader.releaseLock();
  }
}

export async function handleAnalyticsIngestion(
  request: Request,
  { origin, preference, insert, now = Date.now }: IngestionDependencies,
) {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (request.headers.get("origin") !== origin || (fetchSite && fetchSite !== "same-origin")) {
    return respond(403, { error: "origin" });
  }
  if (parsePreference(preference) !== "allow") {
    return respond(403, { error: "consent_required" });
  }
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return respond(415, { error: "content_type" });
  }
  const body = await readJson(request);
  if (body.tooLarge) return respond(413, { error: "payload_too_large" });
  const batch = analyticsBatchSchema.safeParse(body.value);
  if (!batch.success) return respond(400, { error: "invalid_events" });

  const receivedAt = now();
  const outsideWindow = batch.data.events.some(({ occurredAt }) => {
    const timestamp = Date.parse(occurredAt);
    return timestamp < receivedAt - MAX_AGE_MS || timestamp > receivedAt + MAX_FUTURE_MS;
  });
  if (outsideWindow) return respond(400, { error: "invalid_timestamp" });

  try {
    const inserted = await insert(batch.data.events);
    if (inserted === null) {
      return respond(429, { error: "rate_limit" }, { "Retry-After": "60" });
    }
    return respond(200, { inserted, duplicates: batch.data.events.length - inserted });
  } catch {
    return respond(503, { error: "unavailable" });
  }
}
