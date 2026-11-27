import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  ANALYTICS_BATCH_SIZE,
  ANALYTICS_BODY_BYTES,
  analyticsBatchSchema,
  playgroundScene,
} from "../lib/analytics/events";
import { exposureThreshold } from "../lib/analytics/exposure";
import { stickerCoordinates, stickerProperties } from "../lib/analytics/stickers";
import { opaqueAnalyticsId } from "../lib/analytics/opaque-id";
import { placementAt, scenePoint } from "../lib/beach";
import { parsePreference, renewIdentity, sessionIdleMs, VISITOR_LIFETIME_MS } from "../lib/analytics/identity";
import { handleAnalyticsIngestion, type IngestionObservation } from "../lib/analytics/ingestion";
import { rsvpAnalyticsAttribution } from "../lib/analytics/rsvp";

const now = Date.parse("2026-01-01T12:00:00.000Z");
const origin = "https://convite.example";
const identity = { visitorId: randomUUID(), sessionId: randomUUID() };
const pageView = {
  ...identity,
  id: randomUUID(),
  name: "page_viewed",
  occurredAt: new Date(now).toISOString(),
  pagePath: "/",
  properties: {},
  version: 1,
};
const body = JSON.stringify({ events: [pageView] });

test("analytics schemas reject unknown events, sensitive metadata and invalid properties", () => {
  const validActivity = { ...pageView, name: "session_activity", properties: { activeSeconds: 15 } };
  assert.ok(analyticsBatchSchema.safeParse({ events: [pageView, validActivity] }).success);
  const invalid = [
    { ...pageView, name: "sticker_selected" },
    { ...pageView, pagePath: "/?email=guest@example.test" },
    { ...pageView, pagePath: "/#presenca" },
    { ...pageView, version: 2 },
    { ...pageView, section: "presenca" },
    { ...pageView, ip: "192.0.2.1" },
    { ...pageView, properties: { email: "guest@example.test" } },
    { ...pageView, properties: { name: "Guest", x: 22.95, note: "Hello" } },
    { ...pageView, occurredAt: "2026-02-30T12:00:00.000Z" },
    { ...validActivity, properties: { activeSeconds: "15" } },
    { ...validActivity, properties: { activeSeconds: 0 } },
    { ...validActivity, properties: { activeSeconds: 16 } },
    { ...validActivity, properties: { activeSeconds: 1.5 } },
    { ...validActivity, properties: { activeSeconds: 15, input: "private" } },
  ];
  for (const event of invalid) {
    assert.equal(analyticsBatchSchema.safeParse({ events: [event] }).success, false);
  }
  assert.equal(analyticsBatchSchema.safeParse({ events: [] }).success, false);
  assert.equal(analyticsBatchSchema.safeParse({ events: Array(ANALYTICS_BATCH_SIZE + 1).fill(pageView) }).success, false);
});

test("shared identity rolls sessions on inactivity and expires visitors independently", () => {
  assert.equal(sessionIdleMs(undefined), 30 * 60_000);
  assert.equal(sessionIdleMs("0"), 30 * 60_000);
  const idle = sessionIdleMs("10");
  const first = renewIdentity(null, now, idle, randomUUID);
  const anotherTab = renewIdentity(first, now + idle - 1, idle, randomUUID);
  assert.equal(anotherTab.visitorId, first.visitorId);
  assert.equal(anotherTab.sessionId, first.sessionId);
  const next = renewIdentity(anotherTab, anotherTab.lastActivityAt + idle, idle, randomUUID);
  assert.equal(next.visitorId, first.visitorId);
  assert.notEqual(next.sessionId, first.sessionId);
  const longRunning = { ...next, lastActivityAt: now + VISITOR_LIFETIME_MS - 1 };
  const expired = renewIdentity(longRunning, now + VISITOR_LIFETIME_MS, idle, randomUUID);
  assert.notEqual(expired.visitorId, first.visitorId);
  assert.notEqual(expired.sessionId, next.sessionId);
  assert.notEqual(renewIdentity(first, now - 1, idle, randomUUID).visitorId, first.visitorId);
  assert.notEqual(renewIdentity({ ...first, sessionId: "invalid" }, now, idle, randomUUID).visitorId, first.visitorId);
});

test("behavioral contracts accept only defined sections, categories and catalog properties", () => {
  const behavior = (name: string, section: string, properties: unknown) => ({ ...pageView, name, section, properties });
  const placementId = opaqueAnalyticsId("sticker_placement", randomUUID(), "42".repeat(32));
  const sticker = { ...stickerProperties("coco"), x: 0.75, y: 0.8, placementId };
  const valid = [
    behavior("section_viewed", "inicio", {}),
    behavior("navigation_clicked", "onde", { source: "mobile", currentSection: "inicio" }),
    behavior("confirmation_list_revealed", "presenca", { confirmedGuests: 4 }),
    behavior("rsvp_failed", "presenca", { category: "session_expired" }),
    behavior("sticker_placed", "expectativas", sticker),
    behavior("sticker_repositioned", "expectativas", { ...sticker, previousX: 0.5, previousY: 0.8 }),
    behavior("sticker_removed", "expectativas", { ...stickerProperties("meu-capita"), placementId }),
  ];
  assert.ok(analyticsBatchSchema.safeParse({ events: valid }).success);
  const invalid = [
    behavior("section_viewed", "Expectativas", {}),
    behavior("navigation_clicked", "onde", { source: "https://example.test" }),
    behavior("confirmation_list_revealed", "presenca", { confirmedGuests: -1 }),
    behavior("confirmation_list_revealed", "inicio", { confirmedGuests: 2 }),
    behavior("rsvp_failed", "presenca", { category: "not a safe error", name: "private" }),
    behavior("sticker_placed", "expectativas", { ...sticker, collectionId: "haikyu" }),
    behavior("sticker_placed", "expectativas", { ...sticker, placementId: randomUUID() }),
    behavior("sticker_placed", "expectativas", { ...sticker, x: 1.01 }),
    behavior("sticker_repositioned", "expectativas", { ...sticker, previousX: sticker.x, previousY: sticker.y }),
    behavior("sticker_selected", "expectativas", { scene: playgroundScene, stickerId: "meu-capita", collectionId: "personalized" }),
    behavior("sticker_selected", "expectativas", { ...stickerProperties("meu-capita"), photoId: randomUUID() }),
  ];
  for (const event of invalid) assert.equal(analyticsBatchSchema.safeParse({ events: [event] }).success, false, event.name);
});

test("exposure scales to tall sections and coordinates follow artwork through zoom and scrolling", () => {
  assert.equal(exposureThreshold(250, 800), 0.5);
  assert.equal(exposureThreshold(1600, 800), 0.25);
  assert.equal(exposureThreshold(1600, 800, 0.75), 0.375);
  for (const rect of [
    { left: -300, top: -50, width: 1500, height: 1000 },
    { left: 15, top: 220, width: 390, height: 260 },
  ]) {
    const point = scenePoint({ x: rect.left + rect.width * 0.42, y: rect.top + rect.height * 0.83 }, rect);
    const placement = placementAt({ ...point, zone_id: "torcida" }, "coco");
    assert.deepEqual(stickerCoordinates(placement), { x: 0.42, y: 0.83 });
  }
  assert.deepEqual(stickerProperties("meu-capita"), stickerProperties("meu-crawl"));
  const secret = "42".repeat(32);
  const rawId = randomUUID();
  assert.notEqual(opaqueAnalyticsId("sticker_placement", rawId, secret), rawId);
  assert.notEqual(opaqueAnalyticsId("sticker_placement", rawId, secret), opaqueAnalyticsId("rsvp_completed", rawId, secret));
});

test("RSVP attribution requires consent, a strict identity and a valid key", () => {
  const secret = "42".repeat(32);
  assert.equal(parsePreference("unknown"), null);
  assert.equal(rsvpAnalyticsAttribution(undefined, identity, secret).status, "disabled");
  assert.equal(rsvpAnalyticsAttribution("deny", identity, secret).status, "disabled");
  assert.equal(rsvpAnalyticsAttribution("allow", { ...identity, email: "private@example.test" }, secret).status, "disabled");
  assert.equal(rsvpAnalyticsAttribution("allow", identity, "misconfigured").status, "missing_configuration");
  assert.deepEqual(rsvpAnalyticsAttribution("allow", identity, secret), { status: "ready", identity, secret });
});

function request(payload: string | ReadableStream = body, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/analytics/events`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...headers },
    body: payload,
    ...(typeof payload === "string" ? {} : { duplex: "half" }),
  });
}

test("ingestion verifies consent, origin, format and actual byte size before persistence", async () => {
  let calls = 0;
  const deps = { origin: () => origin, preference: "allow", insert: async () => ++calls, now: () => now };
  assert.equal((await handleAnalyticsIngestion(request(), { ...deps, preference: undefined })).status, 403);
  assert.equal((await handleAnalyticsIngestion(request(), { ...deps, preference: "deny" })).status, 403);
  assert.equal((await handleAnalyticsIngestion(request(body, { origin: "https://other.example" }), deps)).status, 403);
  assert.equal((await handleAnalyticsIngestion(request(body, { "sec-fetch-site": "same-site" }), deps)).status, 403);
  assert.equal((await handleAnalyticsIngestion(request(body, { "content-type": "text/plain" }), deps)).status, 415);
  assert.equal((await handleAnalyticsIngestion(request("{"), deps)).status, 400);
  assert.equal((await handleAnalyticsIngestion(request(body, { "content-length": "9000" }), deps)).status, 413);
  const oversized = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(ANALYTICS_BODY_BYTES));
      controller.enqueue(new Uint8Array(1));
      controller.close();
    },
  });
  assert.equal((await handleAnalyticsIngestion(request(oversized), deps)).status, 413);
  assert.equal(calls, 0);
});

test("ingestion reports deduplication, unusable timestamps, throttling and sanitized failures", async () => {
  const deps = { origin: () => origin, preference: "allow", insert: async () => 0, now: () => now };
  const result = await handleAnalyticsIngestion(request(), deps);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { inserted: 0, duplicates: 1 });
  for (const timestamp of [now - 3_600_001, now + 300_001]) {
    const event = { ...pageView, occurredAt: new Date(timestamp).toISOString() };
    const response = await handleAnalyticsIngestion(request(JSON.stringify({ events: [event] })), deps);
    assert.equal(response.status, 400);
  }
  const throttled = await handleAnalyticsIngestion(request(), { ...deps, insert: async () => null });
  assert.equal(throttled.status, 429);
  assert.equal(throttled.headers.get("retry-after"), "60");
  const failure = await handleAnalyticsIngestion(request(), { ...deps, insert: async () => {
    throw new Error("private database error");
  } });
  assert.equal(failure.status, 503);
  assert.deepEqual(await failure.json(), { error: "unavailable" });
});

test("ingestion telemetry correlates sanitized counts without logging event content", async () => {
  const observations: IngestionObservation[] = [];
  const observe = (observation: IngestionObservation) => observations.push(observation);
  const deps = { origin: () => origin, preference: "allow", insert: async () => 0, now: () => now, observe };
  const duplicate = await handleAnalyticsIngestion(request(), deps);
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.headers.get("x-request-id"), observations[0].requestId);
  assert.equal(observations[0].duplicates, 1);
  assert.equal(observations[0].accepted, 0);
  const failure = await handleAnalyticsIngestion(request(), {
    ...deps, insert: async () => { throw Object.assign(new Error("private@example.test"), { code: "57014" }); },
  });
  assert.equal(failure.status, 503);
  assert.equal(observations[1].error, "database_timeout");
  assert.doesNotMatch(JSON.stringify(observations), /private@example|visitorId|sessionId|properties/);
  assert.notEqual(observations[1].requestId, observations[0].requestId);
});
