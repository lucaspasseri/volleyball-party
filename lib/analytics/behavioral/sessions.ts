import { invitationSections, type AnalyticsDevice, type InvitationSection } from "../events";
import { engagement } from "./config";
import type { Segment } from "./filters";
import type { BehavioralEvent, BehavioralSource } from "./source";

const interactionNames = new Set<BehavioralEvent["name"]>([
  "navigation_clicked", "calendar_clicked", "map_clicked", "confirmation_list_revealed", "confirmation_list_hidden",
  "rsvp_started", "rsvp_submitted", "sticker_picker_opened", "sticker_selected",
  "sticker_placed", "sticker_repositioned", "sticker_removed",
]);

export function meaningfulInteraction(event: BehavioralEvent) {
  return interactionNames.has(event.name);
}

export function playgroundInteraction(event: BehavioralEvent) {
  return event.name === "sticker_picker_opened" || event.name.startsWith("sticker_");
}

type ActiveSpan = { start: number; end: number; section: InvitationSection | null };
const unassigned = invitationSections.length;

export function unionActivity(events: BehavioralEvent[]): ActiveSpan[] {
  const points: { at: number; section: number; delta: number }[] = [];
  for (const event of events) {
    const intervals = event.intervals ?? (event.seconds ? [{ fromMs: event.seconds * 1000, toMs: 0 }] : []);
    for (const span of intervals) {
      const section = span.section ? invitationSections.indexOf(span.section) : unassigned;
      points.push({ at: event.at - span.fromMs, section, delta: 1 }, { at: event.at - span.toMs, section, delta: -1 });
    }
  }
  // Sweep overlapping tabs once, favoring an attributed section in stable section order.
  points.sort((a, b) => a.at - b.at);
  const open = new Array<number>(unassigned + 1).fill(0);
  const merged: ActiveSpan[] = [];
  let previous = points[0]?.at ?? 0;
  for (const point of points) {
    if (point.at > previous) {
      const first = open.findIndex(count => count > 0);
      if (first >= 0) {
        const section = invitationSections[first] ?? null;
        const last = merged.at(-1);
        if (last?.end === previous && last.section === section) last.end = point.at;
        else merged.push({ start: previous, end: point.at, section });
      }
    }
    open[point.section] += point.delta;
    previous = point.at;
  }
  return merged;
}

function summarize(events: BehavioralEvent[], activity: ActiveSpan[], from = -Infinity, to = Infinity) {
  const viewed = new Set<InvitationSection>();
  const dwell = new Map<InvitationSection, number>();
  let activeMs = 0;
  let interactions = 0;
  let playground = 0;
  for (const event of events) {
    if (event.section && (event.name === "section_viewed" || event.name === "rsvp_section_viewed")) viewed.add(event.section);
    if (meaningfulInteraction(event)) interactions++;
    if (playgroundInteraction(event)) playground++;
  }
  for (const span of activity) {
    const duration = Math.max(0, Math.min(to, span.end) - Math.max(from, span.start));
    activeMs += duration;
    if (span.section) dwell.set(span.section, (dwell.get(span.section) ?? 0) + duration);
  }
  const sampled = activeMs > 0 || events.some(event => event.intervals || event.seconds);
  const engaged = activeMs >= engagement.activeMs || interactions >= engagement.interactions || viewed.size >= engagement.sections;
  const high = activeMs >= engagement.highActiveMs || interactions >= engagement.highInteractions || viewed.size >= engagement.highSections;
  return { viewed, dwell, activeMs, interactions, playground, sampled, engaged, level: high ? "high" : engaged ? "moderate" : "low" };
}

export function sessionize(source: BehavioralSource, idleMs: number) {
  return source.sessions.map(row => {
    const events: BehavioralEvent[] = [];
    let remainder: BehavioralEvent[] = [];
    for (const [index, event] of row.events.entries()) {
      if (index && event.at - row.events[index - 1].at >= idleMs) {
        remainder = row.events.slice(index);
        break;
      }
      events.push(event);
    }
    const start = events[0].at;
    const last = events[events.length - 1].at;
    const device: AnalyticsDevice = events.find(event => event.device !== null)?.device ?? "unknown";
    const completion = events.findIndex(event => event.name === "rsvp_completed");
    const converted = completion < 0 ? undefined : events[completion];
    const preEvents = converted ? events.slice(0, completion) : events;
    const postEvents = converted ? events.slice(completion + 1) : [];
    const activity = unionActivity(events);
    const summary = summarize(events, activity);
    return {
      visitor: row.visitor, session: row.session, returning: row.returning, start, last, device, converted,
      events, preEvents, postEvents, remainder, expired: last + idleMs <= source.cutoff,
      summary,
      before: converted ? summarize(preEvents, activity, -Infinity, converted.at) : summary,
      after: converted ? summarize(postEvents, activity, converted.at) : undefined,
      attributed: events.some(event => event.intervals !== null),
      knownDevice: events.some(event => event.device !== null),
      unsequenced: converted !== undefined && !preEvents.some(event => event.name === "rsvp_submitted" && event.at < converted.at),
    };
  });
}

export type ObservedSession = ReturnType<typeof sessionize>[number];

export function matchesSegment(session: ObservedSession, segment: Segment) {
  const { preEvents, before, converted } = session;
  switch (segment) {
    case "all": return true;
    case "mobile": case "desktop": case "tablet": case "unknown": return session.device === segment;
    case "first": return !session.returning;
    case "returning": return session.returning;
    case "playground": return before.playground > 0;
    case "no-playground": return before.playground === 0;
    case "list": return preEvents.some(event => event.name === "confirmation_list_viewed");
    case "no-list": return !preEvents.some(event => event.name === "confirmation_list_viewed");
    case "details": return before.viewed.has("quando") || before.viewed.has("como");
    case "location": return preEvents.some(event => event.name === "map_clicked");
    case "low": case "moderate": case "high": return before.level === segment;
    case "started": return session.events.some(event => event.name === "rsvp_started");
    case "completed": return converted !== undefined;
    case "attending": return converted?.attendance === true;
    case "no-completion": return converted === undefined;
  }
}
