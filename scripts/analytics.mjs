import { parseArgs } from "node:util";
import pg from "pg";
import { checkDatabaseTarget } from "./database-target.mjs";

function integer(value, name, maximum) {
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > maximum) {
    throw new Error(`${name} must be an integer from 1 to ${maximum}.`);
  }
  return Number(value);
}

async function run() {
  const { positionals, values: options } = parseArgs({
    allowPositionals: true,
    options: { "event-id": { type: "string" }, event: { type: "string" }, limit: { type: "string" }, apply: { type: "boolean" } },
  });
  const [environment, command] = positionals;
  if (positionals.length !== 2 || !["dev", "production"].includes(environment) ||
    !["recent", "counts", "cleanup"].includes(command) ||
    (options.event !== undefined && (command === "cleanup" || !/^[a-z][a-z0-9_]{0,63}$/.test(options.event))) ||
    (options["event-id"] !== undefined && (command === "cleanup" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(options["event-id"]))) ||
    (options.limit !== undefined && command !== "recent") || (options.apply && command !== "cleanup")) {
    throw new Error("Usage: analytics dev|production recent [--event name] [--event-id uuid] [--limit N] | counts [--event name] [--event-id uuid] | cleanup [--apply]");
  }
  const variable = environment === "production" ? "ADMIN_DATABASE_URL" : "DEV_ADMIN_DATABASE_URL";
  const connectionString = process.env[variable];
  if (!connectionString) throw new Error(`Set ${variable} to the direct owner connection.`);
  const limit = integer(options.limit ?? "30", "Limit", 100);
  const retention = command === "cleanup"
    ? integer(process.env.ANALYTICS_RETENTION_DAYS ?? "90", "ANALYTICS_RETENTION_DAYS", 3650)
    : null;

  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
    await checkDatabaseTarget(client, environment);
    await client.query("SET lock_timeout = '5s'");
    await client.query("SET statement_timeout = '30s'");
    const filter = options.event ?? null;
    const eventId = options["event-id"] ?? null;
    if (eventId && !(await client.query("select 1 from pesca.events where id = $1", [eventId])).rowCount) {
      throw new Error("Unknown event ID.");
    }
    switch (command) {
      case "recent": {
        const { rows } = await client.query(`
          SELECT * FROM pesca.analytics_events WHERE ($1::text IS NULL OR name = $1)
            AND event_id = coalesce($2::uuid, pesca.current_event_id())
          ORDER BY ingested_at DESC, id DESC LIMIT $3
        `, [filter, eventId, limit]);
        console.log(JSON.stringify(rows, null, 2));
        break;
      }
      case "counts": {
        const { rows } = await client.query(`
          SELECT name, count(*) FROM pesca.analytics_events
          WHERE ($1::text IS NULL OR name = $1)
            AND event_id = coalesce($2::uuid, pesca.current_event_id()) GROUP BY name ORDER BY name
        `, [filter, eventId]);
        console.log(JSON.stringify(rows, null, 2));
        break;
      }
      case "cleanup": {
        const cutoff = "ingested_at < statement_timestamp() - make_interval(days => $1::int)";
        if (options.apply) {
          const { rowCount } = await client.query(`DELETE FROM pesca.analytics_events WHERE ${cutoff}`, [retention]);
          console.log(`Deleted ${rowCount} analytics events older than ${retention} days in ${environment}.`);
        } else {
          const { rows: [{ count }] } = await client.query(`SELECT count(*) FROM pesca.analytics_events WHERE ${cutoff}`, [retention]);
          console.log(`${count} analytics events older than ${retention} days in ${environment}. Use --apply to delete them.`);
        }
      }
    }
  } finally {
    await client.end();
  }
}

try {
  await run();
} catch (error) {
  console.error(error.code ?? "Analytics command failed", error.message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted]"));
  process.exitCode = 1;
}
