import type { BehavioralEvent, BehavioralSource } from "../../lib/analytics/behavioral/source";

export const baseTime = Date.parse("2026-07-01T15:00:00Z");
export const makeEvent = (name: BehavioralEvent["name"], offset: number, fields: Partial<BehavioralEvent> = {}): BehavioralEvent =>
  ({ name, at: baseTime + offset, ingestedAt: baseTime + offset + 1000, section: null,
    attendance: null, device: null, seconds: null, intervals: null, ...fields });
const id = (prefix: number, n: number) => `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function reliabilityCohort(): BehavioralSource {
  const sessions: BehavioralSource["sessions"] = [];
  for (let index = 1; index <= 10; index++) {
    const visitor = id(1, index);
    const events = [makeEvent("page_viewed", 0)];
    if (index <= 8) events.push(makeEvent("rsvp_section_viewed", 100, { section: "presenca" }));
    if (index <= 6) events.push(
      makeEvent("rsvp_started", 200, { section: "presenca", ingestedAt: baseTime + 10_000 }),
      makeEvent("rsvp_started", 250, { section: "presenca" }), // A repeated observed step changes no funnel count.
      makeEvent("rsvp_submitted", 300, { section: "presenca" }),
    );
    if (index === 7) events.push(makeEvent("rsvp_submitted", 300, { section: "presenca" }));
    if (index === 8) events.push(makeEvent("rsvp_started", 100, { section: "presenca" })); // Equal time cannot follow reach.
    if (index <= 4) {
      sessions.push({ visitor, session: id(3, index), returning: true,
        events: [makeEvent("rsvp_completed", 1_810_000, { section: "presenca", attendance: index <= 3 })] });
    } else if (index === 5 || index === 6) {
      events.push(makeEvent("rsvp_failed", 400, { section: "presenca" }));
    }
    sessions.push({ visitor, session: id(2, index), returning: false, events });
  }
  sessions.sort((a, b) => a.events[0].at - b.events[0].at || a.session.localeCompare(b.session));
  return { status: "ok", from: baseTime, to: baseTime + 86_400_000, cutoff: baseTime + 86_400_000,
    buckets: [baseTime], sessions };
}
