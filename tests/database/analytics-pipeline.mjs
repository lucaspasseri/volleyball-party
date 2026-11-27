import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import pg from "pg";
import { publishAnalytics } from "../../scripts/analytics-pipeline.mjs";

const connectionString = process.env.PESCA_TEST_OWNER_URL;
const target = new URL(connectionString);
if (target.username !== "pesca_test_owner" || !/\/pesca-test-[\w]+$/.test(target.searchParams.get("host") ?? "")) {
  throw new Error("Use npm run test:db to run the disposable database tests.");
}
const open = async (url = connectionString) => {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
};
const owner = await open();
const other = await open();
const runtime = await open(process.env.DATABASE_URL);
const sqlValue = async (client, sql, args) => (await client.query(sql, args)).rows[0].value;
const run = (mode, options = {}) => publishAnalytics(owner, { mode, ...options });
const data = async () => (await owner.query("select (to_jsonb(d) - 'run_id') as value from pesca.analytics_daily d order by day")).rows.map(row => row.value);
const state = () => sqlValue(owner, "select to_jsonb(p) as value from pesca.analytics_publication p");
const actor = "pipeline-organizer";
const first = "2026-07-01";
const second = "2026-07-02";
const third = "2026-07-03";
const span = [actor, first, second];
const daily = "select pesca.analytics_daily_export($1, $2, $3) as value";
const overview = name => `select pesca.${name}($1, $2, $3, 'day', null) as value`;
const event = (client, id, visitor, session, at, name = "page_viewed", section = null, properties = {}, schema = 1) => client.query(`
  insert into pesca.analytics_events(id, name, visitor_id, session_id, occurred_at, ingested_at, page_path, section,
    properties, schema_version)
  values ($1,$2,$3,$4,$5, clock_timestamp(),'/', $6,$7,$8) on conflict(id) do nothing`,
  [id, name, visitor, session, at, section, JSON.stringify(properties), schema]);
const uid = () => randomUUID();
const expectedDay = (day, events, visitors, sessions, counts, interactors = 0) => ({
  day, event_id: "8a000000-0000-4000-8000-000000000001", visitors, events, sessions,
  event_counts: counts, playground_interactors: interactors,
});
const cli = (args, override = {}) => spawnSync(process.execPath, ["scripts/analytics-pipeline.mjs", "dev", ...args], {
  encoding: "utf8", env: { ...process.env, ANALYTICS_PIPELINE_DATABASE_URL: connectionString, ...override },
});
try {
  await owner.query("truncate pesca.analytics_events");
  await owner.query("insert into pesca.organizers values ($1)", [actor]);
  const previous = readFileSync(new URL("../../db/013_analytics_metrics.sql", import.meta.url), "utf8");
  await owner.query(previous.replace("pesca.analytics_report(", "pesca.goal6_analytics_report("));
  assert.equal((await run("incremental")).failure, "initialization_required");
  assert.equal((await sqlValue(runtime, daily, span)).status, "pending");
  assert.equal(await sqlValue(runtime, daily, ["guest", first, second]), null);
  await assert.rejects(runtime.query("select * from pesca.analytics_event_fact"), { code: "42501" });
  await assert.rejects(runtime.query("select pesca.analytics_pipeline_start(gen_random_uuid(), 'full', null, null)"), { code: "42501" });

  const same = uid(), otherVisitor = uid(), session = uid(), firstEvent = uid(), late = uid();
  const conversion = "88888888-8888-8888-8888-888888888888";
  await event(owner, firstEvent, same, session, "2026-07-02T02:59:59Z");
  await event(owner, conversion, same, session, "2026-07-02T02:59:59Z", "rsvp_completed", "presenca");
  await event(owner, uid(), same, session, "2026-07-02T03:00:00Z");
  await event(owner, uid(), otherVisitor, uid(), "2026-07-02T03:00:00Z");
  await event(owner, uid(), uid(), uid(), "2026-07-02T03:00:00Z");
  await event(owner, uid(), same, session, "2026-07-02T03:00:10Z", "session_activity", null, { activeSeconds: 5 });
  await event(owner, uid(), same, session, "2026-07-02T03:00:10Z", "session_activity", null,
    { activeSeconds: 2, intervals: [{ fromMs: 2000, toMs: 0, section: "presenca" }] }, 2);
  await event(owner, uid(), otherVisitor, uid(), "2026-07-02T03:00:50Z", "sticker_selected", "expectativas",
    { scene: "copacabana-v1", collectionId: "beach", stickerId: "coco" });
  await event(owner, uid(), uid(), uid(), "1999-12-31T03:00:00Z");
  const normalized = await owner.query(`select schema_version, legacy_activity_seconds, activity
    from pesca.analytics_event_fact where name = 'session_activity' order by schema_version`);
  assert.deepEqual(normalized.rows, [
    { schema_version: 1, legacy_activity_seconds: 5, activity: null },
    { schema_version: 2, legacy_activity_seconds: null, activity: [{ fromMs: 2000, toMs: 0, section: "presenca" }] },
  ]);
  const original = await sqlValue(owner, overview("goal6_analytics_report"), span);
  assert.equal(original.overview.visitors, 3);
  assert.equal(original.overview.sessions, 4);
  assert.equal(original.overview.converted / original.overview.conversionVisitors, 1 / 3);
  const dayRates = [];
  for (const day of [first, second]) {
    const { overview: metrics } = await sqlValue(owner, overview("goal6_analytics_report"), [actor, day, day]);
    dayRates.push(metrics.converted / metrics.conversionVisitors);
  }
  assert.deepEqual(dayRates, [1, 0]);
  assert.notEqual((dayRates[0] + dayRates[1]) / 2, original.overview.converted / original.overview.conversionVisitors);
  assert.equal(original.overview.seconds, 5);
  assert.deepEqual(original.buckets.map(bucket => bucket.visitors), [1, 3]);
  assert.equal(original.buckets.reduce((sum, bucket) => sum + bucket.visitors, 0), 4);
  assert.equal((await run("full")).status, "published");
  assert.deepEqual(await data(), [
    expectedDay(first, 2, 1, 1, { page_viewed: 1, rsvp_completed: 1 }),
    expectedDay(second, 6, 3, 4, { page_viewed: 3, session_activity: 2, sticker_selected: 1 }, 1),
  ]);
  assert.deepEqual(await sqlValue(runtime, overview("analytics_report"), span), original);
  assert.equal((await sqlValue(runtime, daily, span)).rows.length, 2);
  assert.equal((await sqlValue(runtime, daily, [actor, third, third])).rows.length, 0);
  const before = await state();
  assert.equal((await run("incremental")).status, "no_changes");
  assert.deepEqual(await state(), before);
  assert.equal(typeof (await sqlValue(runtime, "select pesca.analytics_data_studio($1) as value", [actor])).observedAt, "string");

  await event(owner, firstEvent, same, session, "2026-07-02T02:59:59Z");
  assert.equal((await run("incremental")).status, "no_changes");
  await event(owner, late, same, session, "2026-07-01T23:00:00Z", "map_clicked", "onde");
  assert.equal((await sqlValue(runtime, daily, span)).status, "pending");
  assert.equal((await sqlValue(runtime, daily, [actor, second, second])).status, "ready");
  assert.equal((await sqlValue(runtime, overview("analytics_report"), span)).overview.events, 9);
  assert.equal((await run("incremental")).affectedDays, 1);
  await owner.query("update pesca.analytics_events set occurred_at = '2026-07-03T08:00:00Z' where id = $1", [late]);
  await owner.query("delete from pesca.analytics_events where id = $1", [conversion]);
  const planned = cli(["backfill", first, first, "--plan"]);
  assert.equal(planned.status, 0, planned.stderr);
  assert.equal(JSON.parse(planned.stdout).sourceEvents, 1);
  assert.equal((await run("backfill", { from: first, to: first })).affectedDays, 1);
  assert.equal((await run("incremental", { batch: 1 })).affectedDays, 1);
  const afterIncremental = await data();
  assert.deepEqual(afterIncremental.map(row => row.events), [1, 6, 1]);
  assert.equal((await run("full")).status, "published");
  assert.deepEqual(await data(), afterIncremental);
  const reconciliation = cli(["reconcile"]);
  assert.equal(reconciliation.status, 0, reconciliation.stderr);
  assert.deepEqual(JSON.parse(reconciliation.stdout).discrepancies, 0);
  assert.deepEqual(JSON.parse(reconciliation.stdout).excludedSourceEvents, 1);
  await owner.query("update pesca.analytics_daily set event_counts = '{}' where day = $1", [first]);
  const mismatch = cli(["reconcile"]);
  assert.equal(mismatch.status, 2, mismatch.stderr);
  assert.deepEqual(JSON.parse(mismatch.stdout).discrepancyDays, [first]);
  assert.equal((await run("backfill", { from: first, to: first })).status, "published");
  const outage = cli(["status"], { ANALYTICS_PIPELINE_DATABASE_URL: "postgresql://nobody@127.0.0.1:1/postgres" });
  assert.equal(outage.status, 1);
  assert.match(outage.stderr, /"failure":"database_unavailable"/);

  await other.query("select pg_advisory_lock(hashtext('pesca.analytics_pipeline'))");
  assert.equal((await run("incremental")).status, "busy");
  await other.query("select pg_advisory_unlock(hashtext('pesca.analytics_pipeline'))");

  await owner.query("delete from pesca.analytics_events where id = $1", [late]);
  assert.equal((await sqlValue(runtime, daily, [actor, third, third])).status, "pending");
  const published = await state();
  await owner.query(`create function pesca.test_bad_daily() returns trigger language plpgsql as $$
    begin new.event_counts := '{}'; return new; end $$;
    create trigger corrupt_daily before insert on pesca.analytics_daily
    for each row execute function pesca.test_bad_daily()`);
  assert.equal((await run("backfill", { from: first, to: third })).failure, "data_quality");
  assert.deepEqual(await data(), afterIncremental);
  assert.deepEqual(await state(), published);
  await owner.query("drop trigger corrupt_daily on pesca.analytics_daily");
  await owner.query(`create function pesca.test_bad_publication() returns trigger language plpgsql as $$
    begin raise exception 'injected publication failure'; end $$;
    create trigger fail_publication before insert on pesca.analytics_publication
    for each row execute function pesca.test_bad_publication()`);
  assert.equal((await run("incremental")).failure, "publication");
  assert.deepEqual(await state(), published);
  assert.deepEqual(await data(), afterIncremental);
  await owner.query("drop trigger fail_publication on pesca.analytics_publication");

  const abandoned = uid();
  const interrupted = await open();
  try {
    await interrupted.query("select pesca.analytics_pipeline_start($1, 'incremental', null, null)", [abandoned]);
    await interrupted.query("begin isolation level repeatable read");
    const inFlight = await sqlValue(interrupted, "select pesca.analytics_publish($1, 31) as value", [abandoned]);
    assert.equal(inFlight.status, "published");
    assert.deepEqual(await state(), published);
  } finally {
    // Disconnect without committing the publication, as an interrupted job would.
    await interrupted.end();
  }
  assert.equal((await run("incremental")).status, "published");
  assert.equal(await sqlValue(owner, "select status as value from pesca.analytics_pipeline_runs where id = $1", [abandoned]), "interrupted");
  assert.deepEqual((await sqlValue(runtime, daily, [actor, third, third])).rows, []);

  await owner.query(`create sequence pesca.test_retry;
    create function pesca.test_serialization() returns trigger language plpgsql as $$
    begin if nextval('pesca.test_retry') = 1 then raise serialization_failure; end if; return new; end $$;
    create trigger retry_daily before insert on pesca.analytics_daily
    for each row execute function pesca.test_serialization()`);
  await event(owner, uid(), same, session, "2026-07-02T02:55:00Z");
  assert.equal((await run("incremental")).attempt, 2);
  await owner.query("drop trigger retry_daily on pesca.analytics_daily");

  const racing = uid();
  const priorToRace = await state();
  await event(owner, uid(), same, session, "2026-07-02T02:56:00Z");
  await owner.query("select pesca.analytics_pipeline_start($1, 'incremental', null, null)", [racing]);
  await owner.query("begin isolation level repeatable read");
  await owner.query("select count(*) from pesca.analytics_dirty_days");
  await event(other, uid(), same, session, "2026-07-02T02:57:00Z");
  await assert.rejects(owner.query("select pesca.analytics_publish($1, 31)", [racing]), { code: "40001" });
  await owner.query("rollback");
  assert.deepEqual(await state(), priorToRace);
  assert.equal((await run("incremental")).status, "published");
  assert.equal((await data())[0].events, 4);

  await owner.query(`create role pesca_schedule_test login;
    grant usage on schema pesca to pesca_schedule_test;
    grant execute on function pesca.analytics_pipeline_start(uuid,text,date,date),
      pesca.analytics_pipeline_fail(uuid,text), pesca.analytics_publish(uuid,integer) to pesca_schedule_test`);
  const scheduleUrl = new URL(connectionString);
  scheduleUrl.username = "pesca_schedule_test";
  const scheduler = await open(scheduleUrl.toString());
  try {
    await assert.rejects(scheduler.query("select * from pesca.analytics_events"), { code: "42501" });
    await assert.rejects(publishAnalytics(scheduler, { mode: "full" }), { code: "42501" });
    assert.equal((await publishAnalytics(scheduler, { mode: "incremental" })).status, "no_changes");
  } finally {
    await scheduler.end();
  }
  await owner.query("truncate pesca.analytics_events");
  assert.equal((await sqlValue(runtime, daily, span)).status, "pending");
  assert.equal((await run("incremental")).status, "published");
  assert.deepEqual(await data(), []);
  console.log("Pipeline fixture, equivalence, access, failure recovery and retention assertions passed.");
} finally {
  await Promise.all([owner.end(), other.end(), runtime.end()]);
}
