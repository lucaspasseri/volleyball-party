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
  const url = (role) =>
    `postgresql://${role}@localhost/postgres?host=${encodeURIComponent(root)}`;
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
  if (process.argv[2] === "--e2e") {
    child = spawn(
      process.execPath,
      [
        "node_modules/@playwright/test/cli.js",
        "test",
        "--config",
        "playwright.rsvp.config.ts",
        ...process.argv.slice(3),
      ],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          DATABASE_URL: url("pesca_runtime"),
          PESCA_TEST_OWNER_URL: url("pesca_test_owner"),
        },
      },
    );
    process.exitCode = await new Promise((resolve, reject) => {
      child.on("error", reject);
      child.on("exit", (code) => resolve(code ?? 1));
    });
  } else {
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
  }
} finally {
  if (started) run("pg_ctl", ["-D", cluster, "-m", "fast", "stop"]);
  rmSync(root, { recursive: true, force: true });
}
