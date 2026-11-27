import pg from "pg";
import { checkDatabaseTarget } from "./database-target.mjs";
import { analyticsEventNames } from "../lib/analytics/events.ts";
import { buildBehavioralReport } from "../lib/analytics/behavioral/report.ts";
import { readBehavioralFilters } from "../lib/analytics/behavioral/filters.ts";
import { behavioralSource } from "../lib/analytics/behavioral/source.ts";
import { analyticsReportSchema } from "../lib/analytics/reporting/contract.ts";
import { sessionIdleMs } from "../lib/analytics/identity.ts";

const environment = process.argv[2] ?? "dev";
if (!["dev", "production"].includes(environment) || process.argv.length > 3) {
  console.error("Usage: npm run analytics:verify -- [dev|production]");
  process.exit(1);
}

const variable = environment === "production" ? "ADMIN_DATABASE_URL" : "DEV_ADMIN_DATABASE_URL";
if (!process.env[variable]) {
  console.error(`Set ${variable} to a direct connection for the selected database.`);
  process.exit(1);
}

const results = [];
async function check(name, severity, investigation, run) {
  const started = performance.now();
  const affected = await run();
  results.push({
    name, status: affected === null ? "skipped" : affected === 0 ? "passed" : severity === "high" ? "failed" : "warning",
    affected, severity, durationMs: Math.round(performance.now() - started), investigation,
  });
}

const client = new pg.Client({ connectionString: process.env[variable], connectionTimeoutMillis: 5000 });
try {
  await client.connect();
  await checkDatabaseTarget(client, environment);
  await client.query("begin isolation level repeatable read read only");
  await client.query("set local statement_timeout = '30s'");
  await client.query("set local lock_timeout = '2s'");
  const table = "pesca.analytics_events";
  const count = async (query, params = []) => Number((await client.query(query, params)).rows[0].affected);
  const where = (predicate, params) => count(`select count(*) as affected from ${table} where ${predicate}`, params);

  await check("event_type_and_version", "high", "Compare deployments and migrations with the supported event catalog.", () =>
    where("not (name = any($1)) or schema_version not in (1,2) or (schema_version = 2 and name <> 'session_activity')", [analyticsEventNames]));
  await check("required_fields", "high", "Inspect the analytics shape constraint and any owner-imported rows.", () =>
    where(`visitor_id is null or session_id is null or page_path is distinct from '/'
      or jsonb_typeof(properties) is distinct from 'object'
      or (name not in ('page_viewed','session_activity') and section is null)
      or (name = 'rsvp_completed' and (section is distinct from 'presenca' or properties <> '{}'::jsonb))
      or (name in ('page_viewed','session_activity') and section is not null)`));
  await check("timestamp_integrity", "high", "Check malformed imports and report date handling.", () =>
    where("not isfinite(occurred_at) or not isfinite(ingested_at)"));
  await check("timestamp_skew", "medium", "Review receipt windows, browser clock skew and historical imports.", () =>
    where(`(name <> 'rsvp_completed' and occurred_at > ingested_at + interval '5 minutes')
      or occurred_at > statement_timestamp() + interval '5 minutes'`));
  await check("spatial_coordinates", "high", "Review source scene version, catalog and placement contracts.", () =>
    where(`name in ('sticker_placed','sticker_repositioned','sticker_removed','sticker_selected')
      and not pesca.valid_invitation_behavior(name, section, properties)`));
  await check("activity_duration", "high", "Check sample versions, bounds and recorded interval totals.", () =>
    where(`name = 'session_activity' and not (case when schema_version = 2 then pesca.valid_activity_intervals(properties)
      else (jsonb_typeof(properties->'activeSeconds') = 'number'
        and properties = jsonb_build_object('activeSeconds', properties->'activeSeconds')
        and properties->>'activeSeconds' ~ '^([1-9]|1[0-5])$') is true end)`));
  await check("session_ownership", "high", "Check whether multiple visitor IDs claimed one session. Review any imports before correction.", () =>
    count(`select count(*) as affected from (
      select event_id, session_id from ${table} group by event_id, session_id having count(distinct visitor_id) > 1
    ) conflicts`));
  await check("orphaned_rsvps", "high", "Verify the RSVP guest-profile foreign key and imported records.", () =>
    count(`select count(*) as affected from pesca.rsvps r
      where not exists (select 1 from pesca.guest_profiles g where g.event_id = r.event_id and g.id = r.guest_id)`));
  await check("completion_without_browser_events", "medium", "Compare against consented browser delivery and the retention cutoff.", () =>
    count(`select count(*) as affected from ${table} submitted where submitted.name = 'rsvp_completed'
      and not exists (select 1 from ${table} browser where browser.event_id = submitted.event_id and browser.visitor_id = submitted.visitor_id
        and browser.name <> 'rsvp_completed')`));
  const key = process.env.ANALYTICS_RSVP_SECRET ?? "";
  await check("completion_without_matching_rsvp", "medium", "Check key rotation, retained rows for deleted RSVPs and historical fixtures.", () =>
    !/^[a-f0-9]{64}$/i.test(key) ? null : count(`select count(*) as affected from ${table} events
      where name = 'rsvp_completed' and not exists (
        select 1 from pesca.rsvps r where r.event_id = events.event_id and pesca.analytics_rsvp_event_id(r.id, $1) = events.id
      )`, [key]));

  const { rows: [window] } = await client.query(`
    select (select user_id from pesca.organizers order by user_id limit 1) actor,
      ((statement_timestamp() at time zone 'America/Sao_Paulo')::date - 7)::text as "from",
      ((statement_timestamp() at time zone 'America/Sao_Paulo')::date - 1)::text as "to"
  `);
  const params = [window.actor, window.from, window.to];
  await check("overview_conversion_population", "high", "Check report contracts and verify that conversion counts fit their browser cohort.", async () => {
    if (!window.actor) return null;
    const { rows: [{ report }] } = await client.query("select pesca.analytics_report($1,$2,$3,'day',null) as report", params);
    const parsed = analyticsReportSchema.safeParse(report);
    if (!parsed.success) return 1;
    const { overview: o, eventCounts } = parsed.data;
    return Number(o.converted > o.conversionVisitors || o.conversionVisitors > o.visitors ||
      o.sampled > o.sessions || o.converted > (eventCounts.rsvp_completed ?? 0));
  });
  await check("behavioral_funnel_counts_and_rates", "high", "Reproduce the closed funnel against the deterministic fixture.", async () => {
    if (!window.actor) return null;
    const { rows: [{ report }] } = await client.query("select pesca.analytics_behavioral_source_v2($1,$2,$3,24,'day') as report", params);
    const parsed = behavioralSource.safeParse(report);
    if (!parsed.success) return 1;
    if (parsed.data.status !== "ok") return null;
    const filters = readBehavioralFilters({ de: window.from, ate: window.to }).fields;
    const invalidRate = metric => metric.state === "ok" &&
      (!Number.isFinite(metric.value) || metric.value < 0 || metric.value > 1);
    let checked = 0;
    let invalid = 0;
    for (const unit of ["session", "visitor"]) {
      const computed = buildBehavioralReport(parsed.data, { ...filters, unit }, sessionIdleMs(process.env.NEXT_PUBLIC_ANALYTICS_SESSION_IDLE_MINUTES));
      if (computed.status !== "ok") continue;
      if (invalidRate(computed.overview.conversionRate)) invalid++;
      for (const funnel of computed.funnels) {
        if (invalidRate(funnel.conversion)) invalid++;
        let previous = Infinity;
        for (const step of funnel.steps) {
          if (step.count.state !== "ok") break;
          checked++;
          if (step.count.value > previous || invalidRate(step.rate) || invalidRate(step.dropRate)) invalid++;
          previous = step.count.value;
        }
      }
    }
    return checked ? invalid : null;
  });
  await client.query("commit");
  console.log(JSON.stringify({ environment, reportFrom: window.from, reportTo: window.to, checks: results }, null, 2));
  if (results.some(result => result.status === "failed")) process.exitCode = 2;
} catch (error) {
  console.error(JSON.stringify({ error: "analytics_verification_unavailable",
    ...(typeof error?.code === "string" && /^[A-Z0-9]{5}$/.test(error.code) ? { code: error.code } : {}) }));
  process.exitCode = 1;
} finally {
  await client.end();
}
