import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { totalmem } from "node:os";
import { basename, isAbsolute } from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { buildBehavioralReport } from "../lib/analytics/behavioral/report.ts";
import { behavioralSource } from "../lib/analytics/behavioral/source.ts";
import { publishAnalytics } from "./analytics-pipeline.mjs";
import { readBehavioralFilters } from "../lib/analytics/behavioral/filters.ts";

const url = new URL(process.env.PESCA_TEST_OWNER_URL ?? "http://invalid");
const socket = url.searchParams.get("host") ?? "";
if (url.username !== "pesca_test_owner" || !isAbsolute(socket) || !basename(socket).startsWith("pesca-test-")) {
  throw new Error("Use npm run analytics:benchmark to provision a disposable PostgreSQL cluster.");
}

const client = new pg.Client({ connectionString: url.toString() });
const origin = "2026-07-01";
const end = "2026-07-28";
const actor = "benchmark-organizer";
const overview = name => `select pesca.${name}($1, $2, $3, 'day', null) as value`;
const behavioral = name => `select pesca.${name}($1, $2, $3, 24, 'day') as value`;
const spatial = "select pesca.analytics_spatial_report($1, $2, $3, 'copacabana-v1', null, null, null, null) as value";
const ingest = name => `select pesca.${name}($1::jsonb, 'desktop') as value`;
const filters = readBehavioralFilters({ de: origin, ate: end }).fields;

async function measure(statement, parameters) {
  const times = [];
  let value;
  for (let run = 0; run < 6; run++) {
    const started = performance.now();
    const { rows } = await client.query(statement, parameters);
    times.push(performance.now() - started);
    value = rows[0].value;
  }
  const warm = times.slice(1).sort((a, b) => a - b);
  return { firstMs: round(times[0]), medianMs: round(warm[2]), slowestMs: round(Math.max(...times)), value };
}

const round = number => Number(number.toFixed(2));

async function compare(name, before, after, parameters) {
  const b = await measure(before, parameters);
  const a = await measure(after, parameters);
  const comparable = structuredClone(a.value);
  delete comparable.overview.conversionVisitors;
  assert.deepEqual(comparable, b.value);
  console.log(JSON.stringify({ name, before: { firstMs: b.firstMs, medianMs: b.medianMs, slowestMs: b.slowestMs },
    after: { firstMs: a.firstMs, medianMs: a.medianMs, slowestMs: a.slowestMs }, responseBytes: Buffer.byteLength(JSON.stringify(a.value)),
    sameLegacyValues: true }));
}

async function plans(from, to) {
  const { rows: [{ "QUERY PLAN": [explain] }] } = await client.query(`
    explain (analyze, buffers, format json)
    select name, session_id, occurred_at from pesca.analytics_events
    where occurred_at >= ($1::date::timestamp at time zone 'America/Sao_Paulo')
      and occurred_at < (($2::date + 1)::timestamp at time zone 'America/Sao_Paulo')
  `, [from, to]);
  const plan = explain.Plan;
  const indexes = node => [node["Index Name"], ...(node.Plans ?? []).flatMap(indexes)].filter(Boolean);
  console.log(JSON.stringify({ name: "datePredicate", from, to, node: plan["Node Type"], indexes: indexes(plan),
    rows: plan["Actual Rows"], executionMs: explain["Execution Time"],
    sharedBuffersHit: plan["Shared Hit Blocks"], sharedBuffersRead: plan["Shared Read Blocks"] }));
}

async function pipelineBenchmark() {
  const reportParams = [actor, origin, end];
  const before = await measure(overview("goal6_analytics_report"), reportParams);
  const started = performance.now();
  const full = await publishAnalytics(client, { mode: "full" });
  const fullMs = round(performance.now() - started);
  assert.equal(full.status, "published");
  const after = await measure(overview("analytics_report"), reportParams);
  assert.deepEqual(after.value, before.value);
  const curated = await measure(`select jsonb_agg(to_jsonb(d) order by day) as value
    from pesca.analytics_daily_rollup(array(select $1::date + n from generate_series(0, $2::date - $1::date) n)) d`, [origin, end]);
  const published = await measure(`select jsonb_agg(to_jsonb(d) - 'run_id' order by day) as value
    from pesca.analytics_daily d where day between $1 and $2`, [origin, end]);
  assert.deepEqual(published.value, curated.value);
  const { rows: [storage] } = await client.query(`select pg_total_relation_size('pesca.analytics_events') as raw_bytes,
    pg_total_relation_size('pesca.analytics_daily') as daily_bytes,
    pg_total_relation_size('pesca.analytics_dirty_days') as queue_bytes,
    pg_total_relation_size('pesca.analytics_pipeline_runs') as runs_bytes,
    pg_total_relation_size('pesca.analytics_publication') as checkpoint_bytes`);
  await client.query(`insert into pesca.analytics_events(id, name, visitor_id, session_id, occurred_at, page_path, properties, schema_version)
    values (gen_random_uuid(), 'page_viewed', gen_random_uuid(), gen_random_uuid(), $1::date + time '12:00', '/', '{}', 1)`, [origin]);
  const beforeIncremental = performance.now();
  const incremental = await publishAnalytics(client, { mode: "incremental" });
  const incrementalMs = round(performance.now() - beforeIncremental);
  assert.equal(incremental.affectedDays, 1);
  const beforeBackfill = performance.now();
  const backfill = await publishAnalytics(client, { mode: "backfill", from: origin, to: "2026-07-03" });
  const backfillMs = round(performance.now() - beforeBackfill);
  assert.equal(backfill.affectedDays, 3);
  assert.equal((await client.query("select count(*) as value from pesca.analytics_daily_differences()")).rows[0].value, "0");
  console.log(JSON.stringify({ name: "dataPlatform", goal6OverviewMs: before.medianMs,
    publishedOverviewMs: after.medianMs, curatedDailyMs: curated.medianMs, publishedDailyMs: published.medianMs,
    fullMs, incrementalMs, backfillMs, incrementalEvents: incremental.inputEvents, ...storage }));
}

await client.connect();
try {
  const { rows: [environment] } = await client.query("select version(), current_setting('shared_buffers') as shared_buffers, current_setting('work_mem') as work_mem");
  console.log(JSON.stringify({ name: "environment", ...environment, node: process.version, platform: process.platform, arch: process.arch, memoryGiB: totalmem() / 1024 ** 3 }));
  const originalReport = await readFile(new URL("../db/009_analytics_reporting.sql", import.meta.url), "utf8");
  await client.query(originalReport.slice(originalReport.indexOf("create function pesca.analytics_report("),
    originalReport.indexOf("revoke all on function pesca.analytics_report")).replace("pesca.analytics_report(", "pesca.baseline_analytics_report("));
  const goal6Report = await readFile(new URL("../db/013_analytics_metrics.sql", import.meta.url), "utf8");
  await client.query(goal6Report.replace("pesca.analytics_report(", "pesca.goal6_analytics_report("));
  const originalIngestion = await readFile(new URL("../db/011_behavioral_engagement.sql", import.meta.url), "utf8");
  await client.query(originalIngestion.slice(originalIngestion.indexOf("create function pesca.ingest_analytics_events("),
    originalIngestion.indexOf("create or replace function pesca.ingest_analytics_events(")).replace("pesca.ingest_analytics_events(", "pesca.baseline_ingest_analytics_events("));
  await client.query("insert into pesca.organizers values ($1)", [actor]);

  for (const volume of [1000, 10_000, 40_000, 100_000]) {
    await client.query("truncate pesca.analytics_events, pesca.analytics_ingestion_limit");
    await client.query(`
      with samples as (
        select n, (n - 1) / 10 as session, (n - 1) % 10 as step
        from generate_series(1, $1::integer) n
      )
      insert into pesca.analytics_events
        (id, name, visitor_id, session_id, occurred_at, ingested_at, page_path, section, properties, schema_version)
      select ('10000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,
        (array['page_viewed','section_viewed','confirmation_list_viewed','confirmation_list_revealed',
          'session_activity','sticker_placed','sticker_repositioned','confirmation_list_revealed',
          'navigation_clicked','session_activity'])[step+1],
        ('20000000-0000-4000-8000-' || lpad((session / 2)::text,12,'0'))::uuid,
        ('30000000-0000-4000-8000-' || lpad(session::text,12,'0'))::uuid,
        t, t + interval '1 second', '/',
        case when step in (1,2,3,7,8) then 'presenca' when step in (5,6) then 'expectativas' end,
        case when step in (3,7) then '{"confirmedGuests":1}'::jsonb
          when step in (4,9) then '{"activeSeconds":15}'::jsonb
          when step = 5 then '{"scene":"copacabana-v1","collectionId":"beach","stickerId":"coco","x":0.35,"y":0.65}'::jsonb
          when step = 6 then '{"scene":"copacabana-v1","collectionId":"beach","stickerId":"coco","x":0.45,"y":0.65,"previousX":0.35,"previousY":0.65}'::jsonb
          when step = 8 then '{"source":"cta"}'::jsonb else '{}'::jsonb end, 1
      from samples cross join lateral (
        select '2026-07-01T03:00:00Z'::timestamptz + (session % 28) * interval '1 day'
          + (session / 28) * interval '1 minute' + step * interval '16 seconds' as t
      ) timestamp
    `, [volume]);
    await client.query("analyze pesca.analytics_events");
    console.log(JSON.stringify({ name: "fixture", events: volume, from: origin, to: end }));
    for (const [name, to] of [["overview28Days", end], ["overviewOneDay", origin]]) {
      await compare(name, overview("baseline_analytics_report"), overview("analytics_report"), [actor, origin, to]);
    }
    await plans(origin, origin);
    await plans(origin, end);
    const behavioralParams = [actor, origin, end];
    const before = await measure(behavioral("analytics_behavioral_source"), behavioralParams);
    const after = await measure(behavioral("analytics_behavioral_source_v2"), behavioralParams);
    assert.deepEqual(behavioralSource.parse(before.value), behavioralSource.parse(after.value));
    for (const [name, result] of [["behavioralBefore", before], ["behavioralAfter", after]]) {
      const durations = [];
      const parseTimes = [];
      for (let index = 0; index < 6; index++) {
        const started = performance.now();
        const source = behavioralSource.parse(result.value);
        const parsedAt = performance.now();
        if (source.status !== "ok") throw new Error("Projection unexpectedly hit its size cap.");
        const report = buildBehavioralReport(source, filters, 30 * 60_000);
        if (report.status !== "ok") throw new Error(`Unexpected behavior benchmark status ${report.status}`);
        parseTimes.push(parsedAt - started);
        durations.push(performance.now() - parsedAt);
      }
      console.log(JSON.stringify({ name, sourceFirstMs: result.firstMs, sourceMedianMs: result.medianMs,
        sourceBytes: Buffer.byteLength(JSON.stringify(result.value)),
        parseMedianMs: round(parseTimes.slice(1).sort((a, b) => a - b)[2]), transformFirstMs: round(durations[0]),
        transformMedianMs: round(durations.slice(1).sort((a, b) => a - b)[2]) }));
    }
    const map = await measure(spatial, [actor, origin, end]);
    console.log(JSON.stringify({ name: "spatial", firstMs: map.firstMs, medianMs: map.medianMs,
      responseBytes: Buffer.byteLength(JSON.stringify(map.value)) }));

    await pipelineBenchmark();

    for (const name of ["baseline_ingest_analytics_events", "ingest_analytics_events"]) {
      const times = [];
      for (let run = 0; run < 6; run++) {
        const event = { name: "page_viewed", visitorId: randomUUID(), sessionId: randomUUID(),
          occurredAt: new Date().toISOString(), pagePath: "/", version: 1, properties: {} };
        const body = JSON.stringify(Array.from({ length: 20 }, () => ({ ...event, id: randomUUID() })));
        const start = performance.now();
        const { rows: [{ value }] } = await client.query(ingest(name), [body]);
        if (value !== 20) throw new Error("Synthetic batch was not inserted.");
        times.push(performance.now() - start);
      }
      console.log(JSON.stringify({ name, eventsPerRequest: 20, firstMs: round(times[0]),
        medianMs: round(times.slice(1).sort((a, b) => a - b)[2]) }));
    }
  }
} finally {
  await client.end();
}
