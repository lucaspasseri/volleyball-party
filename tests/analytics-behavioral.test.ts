import { test } from "node:test";
import assert from "node:assert/strict";
import { browserEventSchema } from "../lib/analytics/events";
import { coarseAnalyticsDevice } from "../lib/analytics/device";
import { readBehavioralFilters } from "../lib/analytics/behavioral/filters";
import { funnels, matchFunnel } from "../lib/analytics/behavioral/funnels";
import { stageFor, toTimeline } from "../lib/analytics/behavioral/journeys";
import { buildBehavioralReport } from "../lib/analytics/behavioral/report";
import { sessionize, unionActivity } from "../lib/analytics/behavioral/sessions";
import { behavioralSource, type BehavioralEvent, type BehavioralSource } from "../lib/analytics/behavioral/source";
import { makeEvent, reliabilityCohort } from "./fixtures/analytics-reliability";

const idle = 30 * 60_000;
const event = (name: BehavioralEvent["name"], at: number, fields: Partial<BehavioralEvent> = {}): BehavioralEvent =>
  ({ name, at, ingestedAt: at + 1000, section: null, attendance: null, device: null, seconds: null, intervals: null, ...fields });

test("activity intervals reject overlap, mismatched totals and additional fields", () => {
  const id = "11d821a9-d08e-444a-b75e-0eb0f31b92f1";
  const activity = { id, sessionId: id, visitorId: id, pagePath: "/", occurredAt: "2026-11-12T00:00:00.000Z", version: 2, name: "session_activity" };
  const intervals = [{ fromMs: 2000, toMs: 900, section: "inicio" }, { fromMs: 500, toMs: 0, section: "quando" }];
  assert.equal(browserEventSchema.safeParse({ ...activity, properties: { activeSeconds: 1, intervals } }).success, true);
  for (const properties of [
    { activeSeconds: 2, intervals },
    { activeSeconds: 2, intervals: [{ fromMs: 2400, toMs: 500 }, { fromMs: 600, toMs: 0 }] },
    { activeSeconds: 1, intervals: [{ fromMs: 2000, toMs: 400, href: "example" }] },
  ]) assert.equal(browserEventSchema.safeParse({ ...activity, properties }).success, false);
  assert.equal(coarseAnalyticsDevice("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)"), "tablet");
  assert.equal(coarseAnalyticsDevice("Mozilla/5.0 (Linux; Android 10; K) Mobile"), "mobile");
  assert.equal(coarseAnalyticsDevice("Mozilla/5.0 (X11; Linux x86_64)"), "desktop");
  assert.equal(coarseAnalyticsDevice(null), "unknown");
});

test("foreground time is unioned across tabs and only one section gets credit", () => {
  const spans = unionActivity([
    event("session_activity", 15000, { seconds: 15 }),
    event("session_activity", 20000, { intervals: [{ fromMs: 10000, toMs: 0, section: "como" }] }),
    event("session_activity", 25000, { intervals: [{ fromMs: 10000, toMs: 0, section: "onde" }] }),
  ]);
  assert.deepEqual(spans, [
    { start: 0, end: 10000, section: null },
    { start: 10000, end: 15000, section: "como" },
    { start: 15000, end: 25000, section: "onde" },
  ]);
});

test("funnel permits later entry, discards out-of-order steps and refuses timestamp ties", () => {
  const input = [
    event("page_viewed", 0), event("confirmation_list_viewed", 100), event("page_viewed", 100),
    event("confirmation_list_revealed", 120), event("confirmation_list_viewed", 150),
    event("confirmation_list_revealed", 170), event("confirmation_list_revealed", 190),
  ].map(event => ({ event, canEnter: true }));
  const result = matchFunnel(input, funnels.list.steps, 80);
  assert.deepEqual(result.steps.map(step => step?.at), [0, 150, 170]);
  assert.equal(result.lastEntry, 100);
  assert.equal(matchFunnel(input, funnels.list.steps, 65).steps[2], undefined);
});

function sourceFor(amount: number): BehavioralSource {
  const sessions = Array.from({ length: amount }, (_, index) => {
    const visitor = `private-browser-${index}`;
    const at = index * 1000;
    const events = [
      event("page_viewed", at, { device: index < 5 ? "mobile" : "desktop" }),
      event("section_viewed", at + 100, { section: "inicio" }),
      event("rsvp_section_viewed", at + 200, { section: "presenca" }),
      event("rsvp_started", at + 500, { section: "presenca" }),
      event("rsvp_submitted", at + 800, { section: "presenca" }),
    ];
    if (index >= 5) {
      events.push(event("playground_viewed", at + 900, { section: "expectativas" }));
      events.push(event("sticker_selected", at + 950, { section: "expectativas" }));
    }
    return { visitor, session: `private-session-${index}`, returning: false, events };
  });
  for (let index = 0; index < Math.min(5, amount); index++) {
    sessions.push({ visitor: sessions[index].visitor, session: `private-return-${index}`, returning: true,
      events: [event("rsvp_completed", idle + index * 1000, { attendance: true, section: "presenca" })] });
  }
  return { status: "ok", from: 0, to: 60_000, cutoff: 2 * idle + 60_000, sessions, buckets: [0] };
}

test("eligible visitor funnels may finish in a later session while session funnels require the same session", () => {
  const source = sourceFor(10);
  const fields = readBehavioralFilters({ janela: "1" }).fields;
  const sessions = buildBehavioralReport(source, fields, idle);
  const visitors = buildBehavioralReport(source, { ...fields, unit: "visitor" }, idle);
  assert.equal(sessions.status, "ok");
  assert.equal(visitors.status, "ok");
  if (sessions.status !== "ok" || visitors.status !== "ok") return;
  assert.deepEqual(sessions.funnels[0].conversion, { state: "ok", value: 0 });
  assert.deepEqual(visitors.funnels[0].conversion, { state: "ok", value: 0.5 });
  assert.deepEqual(visitors.journeys.measured, { state: "ok", value: 10 });
  assert.deepEqual(visitors.overview.sessions, { state: "ok", value: 10 });
  assert.doesNotMatch(JSON.stringify(visitors), /private-browser|private-session/);
  assert.equal(buildBehavioralReport(sourceFor(6), { ...fields, device: "mobile" }, idle).status, "suppressed");
  assert.equal(buildBehavioralReport(sourceFor(4), fields, idle).status, "suppressed");
});

test("late stale-session events do not reopen the session and timeline gaps omit activity samples", () => {
  const source = sourceFor(1);
  source.sessions = source.sessions.slice(0, 1);
  source.sessions[0].events.push(event("rsvp_completed", idle + 800, { attendance: true }));
  const [session] = sessionize(source, idle);
  assert.equal(session.expired, true);
  assert.equal(session.converted, undefined);
  assert.equal(session.remainder.length, 1);
  assert.equal(stageFor({ name: "section_viewed", section: "expectativas" }), "details");
  assert.equal(stageFor({ name: "playground_viewed", section: "expectativas" }), "playground");
  assert.deepEqual(toTimeline([event("page_viewed", 100), event("session_activity", 200), event("section_viewed", 300)])
    .map(step => [step.timeMs, step.gapMs]), [[0, 0], [200, 200]]);
});

test("invalid or repeated filter parameters cannot reach the aggregate query", () => {
  for (const params of [
    { janela: "48" }, { profundidade: "20" }, { dispositivo: ["desktop", "mobile"] },
    { intervalo: "hour", de: "2026-11-01", ate: "2026-11-10" },
    { de: "2026-10-01", ate: "2026-11-05" },
  ]) assert.equal(readBehavioralFilters(params).filters, null);
});

test("the fixed 10-visitor cohort counts only strictly ordered observed steps", () => {
  const source = reliabilityCohort();
  assert.equal(new Set(source.sessions.map(session => session.visitor)).size, 10);
  assert.equal(source.sessions.length, 14);
  const paths = new Map<string, { event: BehavioralEvent; canEnter: boolean }[]>();
  for (const session of source.sessions) {
    const events = paths.get(session.visitor) ?? [];
    paths.set(session.visitor, events);
    events.push(...session.events.map(event => ({ event, canEnter: true })));
  }
  const counts = [0, 0, 0, 0, 0];
  for (const events of paths.values()) {
    for (const [index, match] of matchFunnel(events, funnels.rsvp.steps, 3_600_000).steps.entries()) {
      if (match) counts[index]++;
    }
  }
  assert.deepEqual(counts, [10, 8, 6, 6, 4]);
  assert.equal(counts[4] / counts[0], 0.4);
  assert.equal(counts[1] / counts[0], 0.8);
  assert.equal(counts[2] / counts[1], 0.75);
  assert.equal((counts[4] / counts[2]).toFixed(4), "0.6667");

  const filters = readBehavioralFilters({ janela: "1" }).fields;
  const report = buildBehavioralReport(source, { ...filters, unit: "visitor" }, idle);
  assert.equal(report.status, "ok");
  if (report.status !== "ok") return;
  assert.equal(report.funnels[0].steps[1].count.state, "suppressed");
  assert.equal(report.overview.conversionRate.state, "suppressed");
  assert.equal(buildBehavioralReport({ ...source, sessions: [] }, filters, idle).status, "empty");
});

test("compact and legacy projections preserve ordered journey events and coverage", () => {
  const source = reliabilityCohort();
  const wire = { ...source, sessions: source.sessions.map(session => ({
    ...session,
    events: session.events.map(({ name, at, ingestedAt, section, attendance, device, seconds, intervals }) =>
      [name, at, ingestedAt, section, attendance, device, seconds, intervals]),
  })) };
  assert.deepEqual(behavioralSource.parse(wire), behavioralSource.parse(source));
  wire.sessions[0].events[0][1] = Infinity;
  assert.equal(behavioralSource.safeParse(wire).success, false);
  const timeline = toTimeline([makeEvent("page_viewed", 0), makeEvent("section_viewed", 10, { section: "onde" }),
    makeEvent("section_revisited", 10, { section: "inicio" }), makeEvent("section_revisited", 20, { section: "onde" })]);
  assert.deepEqual(timeline.map(step => step.stage), ["invitation", "location", "invitation", "location"]);
  assert.deepEqual(timeline.map(step => step.gapMs), [0, 10, 0, 10]);
});
