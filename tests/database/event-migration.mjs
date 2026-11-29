import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { publishAnalytics } from "../../scripts/analytics-pipeline.mjs";

const ownerUrl = process.env.PESCA_TEST_OWNER_URL;
const target = new URL(ownerUrl);
if (target.username !== "pesca_test_owner" || target.pathname !== "/pesca_event_test" ||
  !/\/pesca-test-[\w]+$/.test(target.searchParams.get("host") ?? "")) {
  throw new Error("Use npm run test:db to run the disposable migration test.");
}
const owner = new pg.Client({ connectionString: ownerUrl });
const runtime = new pg.Client({ connectionString: process.env.DATABASE_URL });
const temp = mkdtempSync(join(tmpdir(), "pesca-event-settings-"));
const configPath = join(temp, "event.json");
const actor = "synthetic-organizer";
const guest = "analytics-demo-1";
const guestInput = {
  full_name: "Another Synthetic Name", attendance_status: "going", companions_count: 0,
  contribution: "", message: "", public_visibility_consent: true, avatar_visibility_consent: false,
};
const span = [actor, "2026-11-11", "2026-11-12"];
const value = async (db, sql, args = []) => (await db.query(sql, args)).rows[0]?.value;
const active = () => value(runtime, "select pesca.active_event_configuration() as value");
const report = (db = runtime) => value(db, "select pesca.analytics_report($1,$2,$3,'day',null) as value", span);
const behavior = (db = runtime) => value(db, "select pesca.analytics_behavioral_source_v2($1,$2,$3,24,'day') as value", span);
const spatial = (db = runtime) => value(db, "select pesca.analytics_spatial_report($1,$2,$3,'copacabana-v1',null,null,null,null) as value", span);
const daily = (db = runtime) => value(db, "select pesca.analytics_daily_export($1,$2,$3) as value", span);
const attendance = () => value(runtime, "select pesca.public_attendance() as value");
const guestView = () => value(runtime, "select pesca.guest_response($1) as value", [guest]);
const stickers = () => value(runtime, "select pesca.character_beach_scene($1) as value", [guest]);
const scope = (id) => value(runtime, "select pesca.use_active_event($1,true) as value", [id]);
const save = (guestId = guest) => value(runtime, "select pesca.save_rsvp($1,$2) as value", [guestId, guestInput]);
const update = (who, event, patch, acknowledge = true) => value(runtime,
  "select pesca.update_event_settings($1,$2,$3,$4,$5) as value", [who, event.id, event.revision, { ...event, ...patch }, acknowledge]);
const cli = (...args) => spawnSync(process.execPath, ["--import", "tsx", "scripts/event.mjs", "dev", ...args], {
  encoding: "utf8", env: { ...process.env, DEV_ADMIN_DATABASE_URL: ownerUrl },
});
const command = (...args) => {
  const result = cli(...args);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

const tables = ["guest_profiles", "rsvps", "character_photos", "sticker_placements", "analytics_events", "analytics_daily",
  "analytics_dirty_days", "analytics_pipeline_runs", "analytics_publication"];
async function rowsWithoutEventId() {
  const snapshots = [];
  for (const table of tables) {
    snapshots.push(await value(owner, `
      select coalesce(jsonb_agg(row order by row::text), '[]'::jsonb) as value
      from (select to_jsonb(t) - 'event_id' - 'speech_message' as row from pesca.${table} t) source
    `));
  }
  return snapshots;
}

try {
  await owner.connect();
  await runtime.connect();
  const dbDirectory = new URL("../../db/", import.meta.url);
  for (const file of readdirSync(dbDirectory).filter(name => name.endsWith(".sql")).sort().slice(0, 17)) {
    await owner.query(readFileSync(new URL(file, dbDirectory), "utf8"));
  }
  await owner.query("insert into pesca.organizers values ($1)", [actor]);
  await owner.query(readFileSync(new URL("../fixtures/analytics-report.sql", import.meta.url), "utf8"));
  const photo = await value(runtime, "select pesca.store_character_photo($1, decode('aa','hex'), 1, null) as value", [guest]);
  assert.ok(photo);
  assert.equal((await value(runtime, `select pesca.write_beach_placement($1,'meu-capita','quadras',0.35,0.6,
    $2,'{"zoom":1,"x":0,"y":0,"rotation":0}',true) as value`, [guest, photo])).ok, true);
  assert.equal((await publishAnalytics(owner, { mode: "full" })).status, "published");
  await owner.query(`insert into pesca.analytics_dirty_days(day) values ('2026-11-15')`);
  const before = await rowsWithoutEventId();
  const original = { report: await report(), behavior: await behavior(), spatial: await spatial(), daily: (await daily()).rows };
  assert.ok(original.report.overview.events > 0 && original.behavior.sessions.length && original.daily.length);

  execFileSync(process.execPath, ["scripts/migrate.mjs", "dev", "--baseline", "017_analytics_dashboard_models.sql"], {
    env: { ...process.env, DEV_ADMIN_DATABASE_URL: ownerUrl }, stdio: "inherit",
  });
  const first = await active();
  assert.equal(first.location_name, "Praia de Copacabana");
  assert.equal(first.meeting_point, null);
  assert.equal(await value(owner, "select bool_and(speech_message is null) as value from pesca.sticker_placements"), true);
  assert.deepEqual(await rowsWithoutEventId(), before);
  for (const table of tables.slice(0, 7)) {
    assert.equal(await value(owner, `select bool_and(event_id = $1) as value from pesca.${table}`, [first.id]), true);
  }
  assert.deepEqual(await report(), original.report);
  assert.deepEqual(await behavior(), original.behavior);
  assert.deepEqual(await spatial(), original.spatial);
  assert.deepEqual((await daily()).rows, original.daily);
  assert.equal((await daily()).event.id, first.id);

  const patch = { starts_at: "2027-02-21T12:00:00Z", ends_at: "2027-02-21T20:00:00Z",
    location_name: "Praia Sintética", latitude: null, longitude: null };
  assert.deepEqual(await update(guest, first, patch), { status: "forbidden" });
  assert.deepEqual(await update(actor, first, patch, false), { status: "acknowledge" });
  await assert.rejects(update(actor, first, { ...patch, latitude: 100, longitude: 0 }), { code: "23514" });
  await assert.rejects(update(actor, first, { ...patch, timezone: "America/Atlantis" }), { code: "23514" });
  const saved = await update(actor, first, patch);
  assert.equal(saved.status, "saved");
  assert.equal(saved.event.id, first.id);
  assert.equal(saved.event.revision, first.revision + 1);
  assert.equal((await active()).location_name, patch.location_name);
  assert.deepEqual(await update(actor, first, patch), { status: "conflict" });
  assert.deepEqual(await rowsWithoutEventId(), before);
  assert.deepEqual(await report(), original.report);
  assert.deepEqual(await spatial(), original.spatial);
  assert.deepEqual(await behavior(), original.behavior);
  const currentExport = await daily();
  assert.equal(Date.parse(currentExport.event.startsAt), Date.parse(patch.starts_at));
  assert.deepEqual(currentExport.rows, original.daily);
  assert.equal(Date.parse(first.starts_at), Date.parse("2027-01-07T12:00Z"));

  const closed = await update(actor, saved.event, { rsvp_deadline: "2026-01-01T00:00:00Z" });
  assert.equal(closed.status, "saved");
  assert.equal((await save("synthetic-new-guest")).code, "closed");
  assert.equal((await save()).ok, true);
  const archivedRsvp = (await guestView()).rsvp;
  assert.equal(archivedRsvp.event_id, first.id);
  const archivedPlacements = await stickers();

  const future = { ...first, name: "Encontro Futuro", timezone: "UTC",
    starts_at: "2028-04-15T09:00", ends_at: "2028-04-15T17:00" };
  writeFileSync(configPath, JSON.stringify({ ...future, ends_at: "2028-04-14T17:00" }));
  assert.notEqual(cli("create", configPath, "--apply").status, 0);
  writeFileSync(configPath, JSON.stringify(future));
  assert.equal(command("create", configPath).applied, false);
  assert.equal(command("status").events.length, 1);
  const initialized = command("create", configPath, "--apply");
  const next = initialized.eventId;
  assert.notEqual(next, first.id);
  assert.equal(initialized.activeEventId, first.id);
  assert.equal(command("activate", next, "--from", first.id).applied, false);
  assert.notEqual(cli("activate", next, "--from", randomUUID(), "--apply").status, 0);
  await runtime.query("begin");
  assert.equal(await scope(first.id), true);
  await owner.query("set lock_timeout = '100ms'");
  await assert.rejects(owner.query("update pesca.active_event set event_id = $1", [next]), { code: "55P03" });
  await owner.query("reset lock_timeout");
  await runtime.query("commit");
  assert.equal(command("activate", next, "--from", first.id, "--apply").applied, true);
  assert.equal((await active()).name, future.name);
  assert.equal(await value(owner, "select count(*)::integer as value from pesca.active_event"), 1);
  assert.deepEqual(await attendance(), { going: 0, maybe: 0, companions: 0, guests: [] });
  assert.deepEqual(await stickers(), []);
  assert.equal(await guestView(), null);
  assert.equal((await report()).overview.events, 0);
  assert.deepEqual((await daily()).rows, []);
  assert.equal((await daily()).event.id, next);

  await runtime.query("begin");
  assert.equal(await scope(first.id), false);
  assert.equal((await save()).code, "stale_event");
  assert.equal(await value(runtime, "select pesca.ingest_analytics_events('[]','desktop') as value"), -1);
  await runtime.query("rollback");
  // Runtime cannot use an arbitrary custom setting to read the older RSVP or photo.
  await runtime.query("begin");
  await runtime.query("select set_config('pesca.event_id',$1,true)", [first.id]);
  assert.equal(await guestView(), null);
  assert.equal(await value(runtime, "select pesca.read_character_photo($1,$2) as value", [guest, photo]), null);
  await runtime.query("rollback");

  await runtime.query("begin");
  assert.equal(await scope(next), true);
  const response = await save();
  assert.equal(response.ok, true);
  assert.notEqual(response.rsvp.id, archivedRsvp.id);
  assert.equal((await value(runtime, "select pesca.save_beach_sticker($1,'coco','quadras',0.35,0.6) as value", [guest])).ok, true);
  const browserEvent = {
    id: randomUUID(), name: "section_viewed", visitorId: "20000000-0000-4000-8000-000000000001",
    sessionId: "30000000-0000-4000-8000-000000000001", occurredAt: "2026-11-11T03:00:15Z",
    pagePath: "/", section: "inicio", properties: {}, version: 1,
  };
  assert.equal(await value(runtime, "select pesca.ingest_analytics_events($1,'desktop') as value", [JSON.stringify([browserEvent])]), 1);
  await runtime.query("commit");
  assert.equal((await stickers())[0].sticker_id, "coco");
  assert.equal((await attendance()).going, 1);
  assert.equal((await report()).overview.events, 1);
  assert.equal((await behavior()).sessions.length, 1);
  assert.equal((await behavior()).sessions[0].returning, false);
  assert.equal((await daily()).status, "pending");
  assert.equal((await publishAnalytics(owner, { mode: "incremental" })).status, "published");
  assert.deepEqual((await daily()).rows.map(row => [row.date, row.events]), [["2026-11-11", 1]]);
  assert.equal(await value(owner, "select count(*)::integer as value from pesca.analytics_daily where day = '2026-11-11'"), 2);
  assert.equal(await value(owner, "select count(*)::integer as value from pesca.analytics_daily_differences()"), 0);
  await owner.query("begin");
  await owner.query("select set_config('pesca.event_id',$1,true)", [first.id]);
  assert.deepEqual(await report(owner), original.report);
  assert.deepEqual(await spatial(owner), original.spatial);
  assert.deepEqual((await daily(owner)).rows, original.daily);
  assert.equal((await value(owner, "select pesca.guest_response($1) as value", [guest])).rsvp.id, archivedRsvp.id);
  assert.deepEqual(await value(owner, "select pesca.character_beach_scene($1) as value", [guest]), archivedPlacements);
  await owner.query("commit");
  console.log("Populated migration, event settings, separate participation, analytics, publication, history and CLI activation passed.");
} finally {
  await Promise.all([owner.end(), runtime.end()]);
  rmSync(temp, { recursive: true, force: true });
}
