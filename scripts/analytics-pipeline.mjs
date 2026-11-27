import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { checkDatabaseTarget } from "./database-target.mjs";

const lock = "hashtext('pesca.analytics_pipeline')";
const version = 1;
const retryable = new Set(["40001", "40P01", "55P03"]);
const readStatus = `
  select jsonb_build_object(
    'publication', (select to_jsonb(p) - 'singleton' from pesca.analytics_publication p),
    'pendingDays', (select count(*) from pesca.analytics_dirty_days),
    'oldestPendingAt', (select min(marked_at) from pesca.analytics_dirty_days),
    'latestReceipt', (select ingested_at from pesca.analytics_events where isfinite(ingested_at)
      order by ingested_at desc limit 1),
    'publishedRows', (select count(*) from pesca.analytics_daily),
    'runs', (select coalesce(jsonb_agg(to_jsonb(j) order by started_at desc, id), '[]'::jsonb)
      from (select * from pesca.analytics_pipeline_runs order by started_at desc, id limit 25) j)
  ) as value
`;

function errorKind(error, phase) {
  const code = error.code ?? "";
  if (code === "P7104") return "publication";
  if (code === "P7101") return "initialization_required";
  if (code === "P7102" || code === "23514" || code === "23505") return "data_quality";
  if (retryable.has(code)) return "concurrency";
  if (code === "57014") return "timeout";
  if (code === "CONFIGURATION" || ["42883", "42P01", "42501", "28P01"].includes(code)) return "configuration";
  if (code.startsWith("08") || ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "57P01", "53300"].includes(code)
    || /timeout expired|connection terminated/i.test(error.message)) return "database_unavailable";
  return phase === "commit" ? "publication" : "transformation";
}

const configError = message => Object.assign(new Error(message), { code: "CONFIGURATION" });

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "") || value < "2000-01-01" || value > "9999-12-30") return false;
  const instant = Date.parse(value);
  return Number.isFinite(instant) && new Date(instant).toISOString().slice(0, 10) === value;
}

function readOptions([environment, mode, ...args]) {
  const usage = "Usage: analytics:pipeline -- dev|production full|incremental|status|reconcile|backfill [FROM TO [--plan]]";
  if (!["dev", "production"].includes(environment) || !["full", "incremental", "status", "reconcile", "backfill"].includes(mode))
    throw configError(usage);
  const [from = null, to = null, plan] = args;
  if (mode === "backfill") {
    if (!validDate(from) || !validDate(to) || to < from || (Date.parse(to) - Date.parse(from)) / 86_400_000 > 365
      || args.length > 3 || (plan !== undefined && plan !== "--plan")) throw configError(usage);
  } else if (args.length) throw configError(usage);

  const batch = Number(process.env.ANALYTICS_PIPELINE_BATCH_DAYS ?? "31");
  if (!Number.isInteger(batch) || batch < 1 || batch > 366)
    throw configError("ANALYTICS_PIPELINE_BATCH_DAYS must be an integer from 1 to 366.");
  const variable = environment === "production" ? "ADMIN_DATABASE_URL" : "DEV_ADMIN_DATABASE_URL";
  const connectionString = process.env.ANALYTICS_PIPELINE_DATABASE_URL || process.env[variable];
  if (!connectionString) throw configError(`Set ANALYTICS_PIPELINE_DATABASE_URL or ${variable} to a direct PostgreSQL connection.`);
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw configError("Invalid PostgreSQL connection URL.");
  }
  if (!["postgresql:", "postgres:"].includes(url.protocol) || /-pooler\./i.test(url.hostname))
    throw configError("The session lock requires a direct PostgreSQL connection.");
  return { environment, mode, from, to, plan: plan === "--plan", batch, connectionString };
}

const value = async (client, sql, args) => (await client.query(sql, args)).rows[0].value;

async function inspect(client, options) {
  if (options.mode === "status") return value(client, readStatus);
  if (options.plan) return value(client, `
    select jsonb_build_object(
      'status', 'planned', 'fromDay', $1::date, 'toDay', $2::date,
      'days', $2::date - $1::date + 1, 'covered',
        exists (select 1 from pesca.analytics_publication)
        and not exists (select 1 from pesca.analytics_dirty_days where day between $1 and $2),
      'sourceEvents', (select count(*) from pesca.analytics_events
        where occurred_at >= $1::date::timestamp at time zone 'America/Sao_Paulo'
        and occurred_at < ($2::date + 1)::timestamp at time zone 'America/Sao_Paulo')) as value
  `, [options.from, options.to]);

  return value(client, `
    with state as (
      select exists (select 1 from pesca.analytics_publication) as initialized,
        (select count(*) from pesca.analytics_dirty_days) as pending
    ), checks as (
      select *, case when initialized and pending = 0 then (
        with differences as materialized (select day from pesca.analytics_daily_differences() result(day))
        select jsonb_build_object('count', (select count(*) from differences),
          'sample', coalesce((select jsonb_agg(day order by day)
            from (select day from differences order by day limit 25) sampled), '[]'::jsonb))
      ) end as discrepancies from state
    )
    select jsonb_build_object('status', case when not initialized then 'initialization_required'
      when pending > 0 then 'pending' when (discrepancies->>'count')::bigint <> 0 then 'failed' else 'passed' end,
      'pendingDays', pending, 'discrepancies', discrepancies->'count', 'discrepancyDays', discrepancies->'sample',
      'excludedSourceEvents', (select count(*) from pesca.analytics_events
        where occurred_at < timestamp '2000-01-01' at time zone 'America/Sao_Paulo'
          or occurred_at >= timestamp '9999-12-31' at time zone 'America/Sao_Paulo')) as value
    from checks
  `);
}

export async function publishAnalytics(client, { mode, from = null, to = null, batch = 31 }) {
  if (!(await value(client, `select pg_try_advisory_lock(${lock}) as value`))) return { status: "busy" };
  const id = randomUUID();
  try {
    await client.query("select pesca.analytics_pipeline_start($1, $2, $3, $4)", [id, mode, from, to]);
    for (let attempt = 1; attempt <= 3; attempt++) {
      let phase = "transformation";
      try {
        await client.query("begin isolation level repeatable read");
        const result = await value(client, "select pesca.analytics_publish($1, $2) as value", [id, batch]);
        phase = "commit";
        await client.query("commit");
        return { id, attempt, ...result };
      } catch (error) {
        const failure = errorKind(error, phase);
        try {
          await client.query("rollback");
        } catch {
          // A later lock holder marks the durable running attempt as interrupted.
          return { id, status: "failed", attempt, failure };
        }
        if (retryable.has(error.code) && attempt < 3) {
          await delay(attempt * 150);
          continue;
        }
        // A failed response during commit can leave its outcome unknown. Never overwrite a published row.
        await client.query("select pesca.analytics_pipeline_fail($1, $2)", [id, failure]).catch(() => {});
        return { id, status: "failed", attempt, failure };
      }
    }
  } finally {
    await client.query(`select pg_advisory_unlock(${lock})`).catch(() => {});
  }
}

async function main() {
  let client;
  const start = performance.now();
  try {
    const options = readOptions(process.argv.slice(2));
    client = new pg.Client({ connectionString: options.connectionString, connectionTimeoutMillis: 10_000,
      statement_timeout: options.mode === "incremental" ? 20_000 : 120_000,
      lock_timeout: 2_000, idle_in_transaction_session_timeout: 10_000 });
    client.on("error", () => {}); // In-flight query errors and the durable run capture the failure.
    await client.connect();
    try {
      await checkDatabaseTarget(client, options.environment);
    } catch (error) {
      if (error.message === "Connected database does not match the selected environment.") throw configError(error.message);
      throw error;
    }
    const result = ["status", "reconcile"].includes(options.mode) || options.plan
      ? await inspect(client, options) : await publishAnalytics(client, options);
    console.log(JSON.stringify({ pipeline: "analytics_daily", version, environment: options.environment,
      mode: options.mode, durationMs: Math.round(performance.now() - start), ...result }));
    if (["failed", "initialization_required"].includes(result.status)) process.exitCode = 2;
    if (["busy", "pending"].includes(result.status)) process.exitCode = 3;
  } catch (error) {
    console.error(JSON.stringify({ pipeline: "analytics_daily", status: "failed", failure: errorKind(error),
      ...(error.code === "CONFIGURATION" ? { message: error.message } : {}) }));
    process.exitCode = 1;
  } finally {
    await client?.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
