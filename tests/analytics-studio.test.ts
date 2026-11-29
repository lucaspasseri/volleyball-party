import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyArtifact } from "../lib/analytics/studio/artifacts";
import { appliedFilters, readStudioParams } from "../lib/analytics/studio/contract";
import { contentHash, metricCells } from "../lib/analytics/studio/serialization";
import { serializeCsv } from "../lib/csv";

const now = new Date("2026-11-27T01:30:00Z");
const dates = { de: "2026-11-01", ate: "2026-11-26" };

test("validates dates in São Paulo and rejects unsupported export parameters", () => {
  assert.equal(readStudioParams({ ...dates, modelo: "daily", ate: "2026-11-27" }, now), null);
  assert.equal(readStudioParams({ ...dates, modelo: "daily", de: "2026-02-30" }, now), null);
  assert.equal(readStudioParams({ ...dates, modelo: "daily", de: "2026-11-26", ate: "2026-11-25" }, now), null);
  assert.equal(readStudioParams({ ...dates, modelo: "conversion", de: "2026-09-01" }, now), null);
  assert.equal(readStudioParams({ ...dates, modelo: "engagement", formato: "csv" }, now), null);
  assert.equal(readStudioParams({ ...dates, modelo: "daily", secao: "presenca" }, now), null);
  assert.equal(readStudioParams({ ...dates, modelo: ["daily", "sections"] }, now), null);
  assert.equal(readStudioParams({ ...dates, modelo: "cells", camada: "unknown" }, now), null);
  assert.equal(readStudioParams({ ...dates, modelo: "cells", cena: "unknown" }, now), null);
  assert.equal(readStudioParams({ ...dates, modelo: "daily", intervalo: "hour" }, now), null);
  assert.deepEqual(appliedFilters(readStudioParams({ ...dates, modelo: "funnel", unidade: "visitor" }, now)!), {
    unit: "visitor", funnelHours: 24,
  });
  assert.deepEqual(appliedFilters(readStudioParams({ ...dates, modelo: "cells", camada: "latest" }, now)!), {
    layout: "copacabana-v1", layer: "latest",
  });
});

test("serializes UTF-8 CSV with stable columns, CRLF, escaped text and protected formulas", () => {
  const csv = serializeCsv({
    columns: ["region", "comment", "value", "missing"],
    rows: [
      ["Presença", "linha um, \"sim\"\nlinha dois", 1.25, null],
      ["=1+2", " \t@SUM(A1)", -2, "\rconteúdo"],
      ["＋2", "-1", 0, "\u0001=3"],
    ],
  });
  assert.equal(csv, '\uFEFF"region","comment","value","missing"\r\n'
    + '"Presença","linha um, ""sim""\nlinha dois",1.25,\r\n'
    + '"\'=1+2","\' \t@SUM(A1)",-2,"\'\rconteúdo"\r\n'
    + '"\'＋2","\'-1",0,"\'\u0001=3"\r\n');
  const empty = dailyArtifact([]);
  assert.equal(empty.status, "empty");
  assert.equal(serializeCsv(empty.tables[0]).split("\r\n").length, 2);
  assert.deepEqual(empty.tables[0].columns.slice(0, 6), [
    "date", "events", "visitors", "sessions", "playground_interactors", "page_viewed",
  ]);
});

test("hashes canonical content and preserves unavailable metric states", () => {
  assert.equal(contentHash({ b: 2, a: [{ y: 1, x: "Praia" }] }), contentHash({ a: [{ x: "Praia", y: 1 }], b: 2 }));
  assert.notEqual(contentHash({ rows: [[1], [2]] }), contentHash({ rows: [[2], [1]] }));
  assert.deepEqual(metricCells({ state: "suppressed" }), [null, "suppressed"]);
  assert.deepEqual(metricCells({ state: "ok", value: 0 }), [0, "ok"]);
});
