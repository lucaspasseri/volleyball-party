import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { opaqueAnalyticsId } from "../../lib/analytics/opaque-id.ts";

const owner = new pg.Client({ connectionString: process.env.PESCA_TEST_OWNER_URL });
const first = new pg.Client({ connectionString: process.env.DATABASE_URL });
const second = new pg.Client({ connectionString: process.env.DATABASE_URL });
const clients = [owner, first, second];
const key = "42".repeat(32);
const payload = {
  full_name: "Synthetic Guest",
  attendance_status: "going",
  message: "",
  contribution: "",
  companions_count: 0,
  public_visibility_consent: false,
  avatar_visibility_consent: false,
};
const browserEvent = {
  id: randomUUID(), name: "page_viewed", visitorId: randomUUID(), sessionId: randomUUID(),
  occurredAt: new Date().toISOString(), pagePath: "/", version: 1, properties: {},
};

async function value(client, sql, params = []) {
  const { rows } = await client.query(sql, params);
  return rows[0].value;
}

const ingest = (client, events) => value(client,
  "select pesca.ingest_analytics_events($1::jsonb,'desktop') as value", [JSON.stringify(events)]);
const save = (client, actor, identity = browserEvent, data = payload) => value(client,
  "select pesca.save_rsvp_with_analytics($1,$2,$3,$4,$5,$6) as value",
  [actor, data, "", identity.visitorId, identity.sessionId, key]);

try {
  await Promise.all(clients.map(client => client.connect()));
  await owner.query("truncate pesca.analytics_ingestion_limit");
  // A lost first response or two concurrent deliveries result in a single event.
  const replay = await Promise.all([ingest(first, [browserEvent]), ingest(second, [browserEvent])]);
  assert.deepEqual(replay.sort(), [0, 1]);
  const exposure = { ...browserEvent, name: "section_viewed", id: randomUUID(), section: "onde" };
  const secondTab = await Promise.all([ingest(first, [exposure]), ingest(second, [{ ...exposure, id: randomUUID() }])]);
  assert.deepEqual(secondTab.sort(), [0, 1]);
  const repeated = { ...browserEvent, name: "map_clicked", id: randomUUID(), section: "onde" };
  assert.equal(await ingest(first, [repeated, { ...repeated, id: randomUUID() }]), 2);

  const valid = { ...browserEvent, id: randomUUID() };
  const invalid = { ...valid, id: randomUUID(), properties: { email: "fixture@example.test" } };
  await assert.rejects(ingest(first, [valid, invalid]), { code: "23514" });
  assert.equal(await ingest(second, [valid]), 1, "invalid batch must roll back every insert");
  await assert.rejects(ingest(first, [{ ...valid, id: randomUUID(), occurredAt: "infinity" }]), {
    code: "23514", constraint: "analytics_finite_timestamps",
  });
  await assert.rejects(first.query("select pesca.record_rsvp_completed($1,$2,$3,now(),true)",
    ["00000000-0000-8000-8000-000000000000", browserEvent.visitorId, browserEvent.sessionId]), { code: "42501" });
  await assert.rejects(first.query("select pesca.analytics_rsvp_event_id($1,$2)", [randomUUID(), key]), { code: "42501" });

  const activity = {
    ...browserEvent, name: "session_activity", version: 2,
    properties: { activeSeconds: 0, intervals: Array.from({ length: 16 }, (_, offset) => ({
      fromMs: 15000 - offset * 10, toMs: 14990 - offset * 10, section: "expectativas",
    })) },
  };
  const large = Array.from({ length: 8 }, () => ({ ...activity, id: randomUUID() }));
  // Select the largest valid HTTP batch for this payload's shape.
  while (Buffer.byteLength(JSON.stringify({ events: large })) > 8192) large.pop();
  const postgresBytes = await value(owner, "select octet_length(($1::jsonb)::text) as value", [JSON.stringify(large)]);
  assert.ok(postgresBytes > 8192, "fixture must reproduce the JSONB reserialization mismatch");
  assert.equal(await ingest(first, large), large.length);

  const outcome = await save(first, "synthetic-rsvp", browserEvent, { ...payload, companions_count: -1 });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.analytics_status, undefined);

  const writes = await Promise.all([
    save(first, "synthetic-rsvp", browserEvent),
    save(second, "synthetic-rsvp", { visitorId: randomUUID(), sessionId: randomUUID() }, { ...payload, attendance_status: "not_going" }),
  ]);
  assert.deepEqual(writes.map(result => result.analytics_status).sort(), ["duplicate", "inserted"]);
  const winner = writes.find(result => result.analytics_status === "inserted");
  const id = opaqueAnalyticsId("rsvp_completed", winner.rsvp.id, key);
  const tracked = await value(owner, "select to_jsonb(events) as value from pesca.analytics_events events where id = $1", [id]);
  assert.equal(tracked.attendance_confirmed, winner.rsvp.attendance_status === "going");
  assert.equal(tracked.occurred_at, tracked.ingested_at);
  assert.deepEqual(tracked.properties, {});
  assert.equal(await save(first, "synthetic-rsvp").then(result => result.analytics_status), "duplicate");
  assert.equal((await save(first, "synthetic-no-consent", { visitorId: null, sessionId: null })).analytics_status, undefined);

  const legacy = await value(first, "select pesca.save_rsvp($1,$2) as value", ["synthetic-legacy", payload]);
  await owner.query("select pesca.record_rsvp_completed($1,$2,$3,now())",
    [opaqueAnalyticsId("rsvp_completed", legacy.rsvp.id, key), browserEvent.visitorId, browserEvent.sessionId]);
  assert.equal((await save(first, "synthetic-legacy")).analytics_status, "duplicate");

  await owner.query("insert into pesca.organizers values ('reliability-organizer')");
  assert.equal(await value(first, "select pesca.analytics_health('synthetic-rsvp') as value"), null);
  const health = await value(first, "select pesca.analytics_health('reliability-organizer') as value");
  assert.ok(health.lastPersistedAt);
  assert.equal(health.ingestionConfigured, true);
  assert.equal(health.reportingReady, true);
  console.log("Analytics concurrency, size boundary, RSVP compatibility and health assertions passed.");
} finally {
  await Promise.allSettled(clients.map(client => client.end()));
}
