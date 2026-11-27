import assert from "node:assert/strict";
import { test } from "node:test";
import { calendarFile } from "../lib/calendar";
import { acceptsRsvp, eventSchema, formatEvent, formatLocation, parseEventSettings } from "../lib/event";
import { invitationMetadata } from "../lib/event-metadata";
import { eventSettingsInput, eventSettingsValues } from "../lib/event-settings";
import { currentEvent } from "./fixtures/event";

const input = eventSettingsInput(eventSettingsValues(currentEvent));
const now = new Date("2026-11-27T12:00:00Z");

test("settings round-trip zoned dates and preserve optional placeholders", () => {
  const parsed = parseEventSettings(input, currentEvent);
  assert.ok(parsed.success);
  const { id, revision, ...configuration } = currentEvent;
  assert.deepEqual(parsed.data, configuration);
  assert.ok(eventSchema.safeParse({ ...parsed.data, id, revision }).success);
  assert.equal(acceptsRsvp(parsed.data, +now), true);
  const deadline = "2027-01-06T12:55:00-03:00";
  assert.equal(acceptsRsvp({ ...parsed.data, rsvp_deadline: deadline }, Date.parse(deadline) - 1), true);
  assert.equal(acceptsRsvp({ ...parsed.data, rsvp_deadline: deadline }, Date.parse(deadline)), false);
  assert.equal(acceptsRsvp({ ...parsed.data, rsvp_enabled: false }, +now), false);
});

test("rejects invalid dates, range, invalid zones, bad coordinates and deadline after start", () => {
  for (const [field, patch] of [
    ["starts_at", { starts_at: "2027-02-30T10:30" }],
    ["ends_at", { ends_at: "2027-01-07T08:59" }],
    ["timezone", { timezone: "America/Atlantis" }],
    ["latitude", { latitude: -92 }],
    ["longitude", { longitude: null }],
    ["name", { name: " " }],
    ["rsvp_deadline", { rsvp_deadline: "2027-01-08T08:30" }],
  ] as const) {
    const result = parseEventSettings({ ...input, ...patch });
    assert.ok(!result.success);
    assert.ok(result.error.issues.some(issue => issue.path[0] === field), field);
  }
});

test("wall times honor the event zone and reject daylight-saving gaps and overlaps", () => {
  const zone = { ...input, timezone: "america/new_york" };
  for (const local of ["2027-03-14T02:30", "2027-11-07T01:30"]) {
    assert.equal(parseEventSettings({ ...zone, starts_at: local, ends_at: `${local.slice(0, 10)}T12:00` }).success, false);
  }
  const parsed = parseEventSettings({ ...zone, starts_at: "2027-03-14T03:30", ends_at: "2027-03-14T05:00" });
  assert.ok(parsed.success);
  assert.equal(parsed.data.starts_at, "2027-03-14T07:30:00.000Z");
  assert.equal(parsed.data.timezone, "America/New_York");
});

test("one edited schedule and venue drive labels, maps, metadata and stable calendar identity", () => {
  const edit = parseEventSettings({
    ...input, starts_at: "2027-02-21T21:45", ends_at: "2027-02-21T23:00", location_name: "Praia da Amostra",
    city: "Cidade de Teste", meeting_point: "Posto 5", latitude: null, longitude: null,
  });
  assert.ok(edit.success);
  const event = { ...currentEvent, ...edit.data, revision: 2 };
  assert.equal(formatEvent(event).date, "2027-02-21");
  assert.equal(formatEvent(event).startHour, "21h45");
  const map = formatLocation(event);
  assert.equal(new URL(map.embedUrl).searchParams.get("q"), "Posto 5, Praia da Amostra, Cidade de Teste");
  assert.equal(new URL(map.mapsUrl).searchParams.get("query"), "Posto 5, Praia da Amostra, Cidade de Teste");
  assert.match(invitationMetadata(event).description!, /21 de fevereiro de 2027 · 21h45 · Praia da Amostra/);
  const ics = calendarFile(event, now).replace(/\r\n /g, "");
  assert.match(ics, /DTSTART:20270222T004500Z/);
  assert.match(ics, /DTEND:20270222T020000Z/);
  assert.match(ics, /LOCATION:Praia da Amostra — Posto 5/);
  assert.match(ics, /SEQUENCE:1/);
  assert.equal(ics.match(/^UID:.+$/m)?.[0], calendarFile(currentEvent, now).match(/^UID:.+$/m)?.[0]);
});
