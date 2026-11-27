import { spawn, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "pesca-test-"));
const cluster = join(root, "data");
let started = false;
let child;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child?.kill(signal));
}
function run(command, args, env = process.env, stdio = "inherit") {
  const result = spawnSync(command, args, { stdio, env, encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (result.stderr) console.error(result.stderr.trim());
    throw new Error(`${command} exited with ${result.status}`);
  }
  return result.stdout;
}
try {
  run("initdb", [
    "-D",
    cluster,
    "-U",
    "pesca_test_owner",
    "--auth=trust",
    "--no-locale",
    "--encoding=UTF8",
  ]);
  run("pg_ctl", [
    "-D",
    cluster,
    "-l",
    join(root, "postgres.log"),
    "-o",
    `-k "${root}" -c listen_addresses=''`,
    "start",
  ]);
  started = true;
  const url = (role, database = "postgres") =>
    `postgresql://${role}@localhost/${database}?host=${encodeURIComponent(root)}`;
  run("psql", [
    url("pesca_test_owner"),
    "-v",
    "ON_ERROR_STOP=1",
    "-f",
    "tests/database/bootstrap.sql",
  ]);
  const migrate = () => run(process.execPath, ["scripts/migrate.mjs", "dev"], {
    ...process.env,
    DEV_ADMIN_DATABASE_URL: url("pesca_test_owner"),
  });
  migrate();
  const testEnv = {
    ...process.env,
    DEV_ADMIN_DATABASE_URL: url("pesca_test_owner"),
    DATABASE_URL: url("pesca_runtime"),
    PESCA_TEST_OWNER_URL: url("pesca_test_owner"),
    ANALYTICS_RSVP_SECRET: "42".repeat(32),
  };
  const verify = (expectFunnels = false) => {
    const result = run(process.execPath, ["--import", "tsx", "scripts/analytics-quality.mjs"], testEnv, "pipe");
    const { checks } = JSON.parse(result);
    assert.equal(checks.find(check => check.name === "event_type_and_version").status, "passed");
    assert.equal(checks.find(check => check.name === "overview_conversion_population").status, "passed");
    if (expectFunnels) {
      assert.equal(checks.find(check => check.name === "behavioral_funnel_counts_and_rates").status, "passed");
    }
    console.log(result.trim());
  };
  if (["--e2e", "--landing"].includes(process.argv[2])) {
    child = spawn(
      process.execPath,
      [
        "node_modules/@playwright/test/cli.js",
        "test",
        "--config",
        process.argv[2] === "--landing" ? "playwright.config.ts" : "playwright.rsvp.config.ts",
        ...process.argv.slice(3),
      ],
      {
        stdio: "inherit",
        env: testEnv,
      },
    );
    process.exitCode = await new Promise((resolve, reject) => {
      child.on("error", reject);
      child.on("exit", (code) => resolve(code ?? 1));
    });
  } else if (process.argv[2] === "--benchmark") {
    run(process.execPath, ["--import", "tsx", "scripts/analytics-benchmark.mjs"], testEnv);
  } else if (process.argv[2] === "--fixtures") {
    run("psql", [url("pesca_test_owner"), "-v", "ON_ERROR_STOP=1",
      "-c", "insert into pesca.organizers values ('synthetic-organizer')",
      "-f", "tests/fixtures/analytics-report.sql",
      "-f", "tests/fixtures/analytics-spatial.sql",
      "-f", "tests/fixtures/analytics-behavioral.sql",
      "-c", `update pesca.analytics_events
        set occurred_at = occurred_at + ((current_date - date '2026-11-17') - 1) * interval '1 day',
            ingested_at = occurred_at + ((current_date - date '2026-11-17') - 1) * interval '1 day' + interval '1 second'`,
    ]);
    verify(true);
  } else if (process.argv.length === 2) {
    migrate(); // Replaying a synchronized catalog must be a no-op.
    run("psql", [
      url("pesca_test_owner"),
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      "tests/database/rsvp.sql",
      "-f",
      "tests/database/beach.sql",
      "-f",
      "tests/database/characters.sql",
      "-f",
      "tests/database/analytics.sql",
      "-f",
      "tests/database/analytics-report.sql",
      "-f",
      "tests/database/analytics-spatial.sql",
      "-f",
      "tests/database/analytics-behavioral.sql",
    ]);
    const analytics = (...args) => run(process.execPath, ["scripts/analytics.mjs", "dev", ...args], {
      ...process.env,
      DEV_ADMIN_DATABASE_URL: url("pesca_test_owner"),
      ANALYTICS_RETENTION_DAYS: "90",
    }, "pipe");
    assert.match(analytics("cleanup"), /^1 analytics events older/);
    const [expired] = JSON.parse(analytics("recent", "--event", "page_viewed", "--limit", "1"));
    assert.deepEqual(expired.properties, {});
    assert.match(analytics("cleanup", "--apply"), /^Deleted 1 analytics events/);
    assert.deepEqual(JSON.parse(analytics("counts")), [{ name: "rsvp_completed", count: "1" }]);
    console.log("Analytics CLI and retention assertions passed.");
    run(process.execPath, ["--import", "tsx", "tests/database/analytics-reliability.mjs"], testEnv);
    verify();
    run("psql", [url("pesca_test_owner"), "-v", "ON_ERROR_STOP=1", "-c", `
      insert into pesca.analytics_events
        (id, name, visitor_id, session_id, occurred_at, page_path, properties, schema_version)
      select gen_random_uuid(), 'page_viewed', gen_random_uuid(), session_id, now(), '/', '{}', 1
      from pesca.analytics_events where name = 'page_viewed' limit 1
    `]);
    const flagged = spawnSync(process.execPath, ["--import", "tsx", "scripts/analytics-quality.mjs"], {
      env: testEnv, encoding: "utf8",
    });
    assert.equal(flagged.status, 2, flagged.stderr);
    assert.equal(JSON.parse(flagged.stdout).checks.find(check => check.name === "session_ownership").affected, 1);
    console.log("Analytics verifier integrity-failure exit code passed.");
    run(process.execPath, ["tests/database/analytics-pipeline.mjs"], testEnv);
    run("psql", [url("pesca_test_owner"), "-v", "ON_ERROR_STOP=1", "-c", "create database pesca_event_test"]);
    run(process.execPath, ["tests/database/event-migration.mjs"], {
      ...testEnv,
      PESCA_TEST_OWNER_URL: url("pesca_test_owner", "pesca_event_test"),
      DATABASE_URL: url("pesca_runtime", "pesca_event_test"),
    });
  } else {
    throw new Error("Use npm run test:db, test:e2e:rsvp, analytics:fixtures or analytics:benchmark.");
  }
} finally {
  if (started) run("pg_ctl", ["-D", cluster, "-m", "fast", "stop"]);
  rmSync(root, { recursive: true, force: true });
}
