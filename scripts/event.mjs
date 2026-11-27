import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import pg from "pg";
import { z } from "zod";
import { parseEventSettings } from "../lib/event.ts";
import { checkDatabaseTarget } from "./database-target.mjs";

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { apply: { type: "boolean" }, from: { type: "string" } },
  });
  const [environment, command, target] = positionals;
  if (positionals.length > 3 || !["dev", "production"].includes(environment) ||
    !["status", "create", "activate"].includes(command) ||
    (command === "status" ? target || values.apply || values.from : !target) ||
    (command === "create" && values.from) ||
    (command === "activate" && (!z.uuid().safeParse(target).success || !z.uuid().safeParse(values.from).success))) {
    throw new Error("Usage: event dev|production status | create <settings.json> [--apply] | activate <event-id> --from <active-id> [--apply]");
  }

  let config;
  if (command === "create") {
    const parsed = parseEventSettings(JSON.parse(readFileSync(target, "utf8")));
    if (!parsed.success) {
      throw new Error(`Invalid event fields: ${[...new Set(parsed.error.issues.map(issue => issue.path.join(".")))].join(", ")}`);
    }
    config = parsed.data;
  }

  const variable = environment === "production" ? "ADMIN_DATABASE_URL" : "DEV_ADMIN_DATABASE_URL";
  if (!process.env[variable]) throw new Error(`Set ${variable} to the direct owner connection.`);
  const client = new pg.Client({ connectionString: process.env[variable], connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await checkDatabaseTarget(client, environment);
    await client.query(values.apply ? "begin" : "begin read only");
    await client.query("set local lock_timeout = '5s'");
    await client.query("set local statement_timeout = '10s'");
    const { rows: [pointer] } = await client.query(values.apply && command === "activate"
      ? "select event_id from pesca.active_event for update"
      : "select event_id from pesca.active_event");
    if (!pointer) throw new Error("Active event is missing.");
    let result;
    if (command === "status") {
      const { rows: events } = await client.query("select id, name, starts_at, timezone from pesca.events order by starts_at, id");
      result = { activeEventId: pointer.event_id, events };
    } else if (command === "create") {
      const id = values.apply ? randomUUID() : null;
      if (id) {
        await client.query("insert into pesca.events select * from jsonb_populate_record(null::pesca.events, $1)", [
          { ...config, id, revision: 1 },
        ]);
      }
      result = { applied: Boolean(id), eventId: id, activeEventId: pointer.event_id, name: config.name, startsAt: config.starts_at };
    } else {
      if (pointer.event_id !== values.from) throw new Error("Active event changed. Check status and confirm the current ID.");
      if (pointer.event_id === target) throw new Error("Choose a different event.");
      const { rows: [event] } = await client.query(`
        select e.id, e.name,
          not exists (select 1 from pesca.guest_profiles p where p.event_id = e.id)
          and not exists (select 1 from pesca.analytics_events a where a.event_id = e.id)
          and not exists (select 1 from pesca.analytics_daily d where d.event_id = e.id)
          and not exists (select 1 from pesca.analytics_dirty_days q where q.event_id = e.id) as empty
        from pesca.events e where e.id = $1
      `, [target]);
      if (!event?.empty) throw new Error("Choose an existing event with empty participation and analytics.");
      if (values.apply) await client.query("update pesca.active_event set event_id = $1", [target]);
      result = { applied: Boolean(values.apply), previousEventId: pointer.event_id, nextEventId: event.id, name: event.name };
    }
    await client.query("commit");
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await client.end();
  }
}

try {
  await main();
} catch (error) {
  const message = error.code ? "Check the target database, migration state and configuration." : error.message;
  console.error(error.code ?? "Event command failed", message);
  process.exitCode = 1;
}
