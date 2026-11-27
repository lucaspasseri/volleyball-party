import type { BehavioralFilters } from "./filters";
import { definesRsvpOutcome } from "./filters";
import { groupCount, protectedQuantiles, ratio, safeSplit, suppressed, unavailable, value, type Metric } from "./privacy";
import type { ObservedSession } from "./sessions";
import type { BehavioralEvent, BehavioralSource } from "./source";

type Step = { label: string; matches: (event: BehavioralEvent) => boolean };
const step = (label: string, ...names: BehavioralEvent["name"][]): Step =>
  ({ label, matches: event => names.includes(event.name) });

const invite = step("Convite aberto", "page_viewed");
export const funnels = {
  rsvp: { label: "Confirmação de presença", steps: [
    invite,
    { label: "Seção de presença vista", matches: (event: BehavioralEvent) =>
      event.name === "rsvp_section_viewed" || (event.name === "section_viewed" && event.section === "presenca") },
    step("Resposta iniciada", "rsvp_started"),
    step("Resposta enviada", "rsvp_submitted"),
    step("Resposta salva", "rsvp_completed"),
  ] },
  playground: { label: "Figurinhas", steps: [
    step("Praia vista", "playground_viewed"),
    step("Figurinha escolhida", "sticker_selected"),
    step("Figurinha colocada", "sticker_placed"),
    step("Figurinha movida", "sticker_repositioned"),
  ] },
  list: { label: "Lista de presença", steps: [
    invite,
    step("Lista vista", "confirmation_list_viewed"),
    step("Lista aberta", "confirmation_list_revealed"),
  ] },
} satisfies Record<string, { label: string; steps: Step[] }>;

type FunnelEvent = { event: BehavioralEvent; canEnter: boolean };
type Match = { at: number; entry: number; previous?: Match };

export function matchFunnel(events: FunnelEvent[], steps: Step[], windowMs: number) {
  const latest: (Match | undefined)[] = Array(steps.length).fill(undefined);
  const first: (Match | undefined)[] = Array(steps.length).fill(undefined);
  let previousTime = -Infinity;
  let beforeCurrent = latest.slice();
  for (const { event, canEnter } of events) {
    if (event.at !== previousTime) {
      beforeCurrent = latest.slice();
      previousTime = event.at;
    }
    for (let index = steps.length - 1; index >= 0; index--) {
      if (!steps[index].matches(event)) continue;
      const previous = beforeCurrent[index - 1];
      if (index ? !previous || event.at - previous.entry > windowMs : !canEnter) continue;
      const match = { at: event.at, entry: previous?.entry ?? event.at, previous };
      const current = latest[index];
      if (!current || match.entry > current.entry) latest[index] = match;
      first[index] ??= match;
    }
  }
  return { steps: first, lastEntry: latest[0]?.at };
}

function groupEvents(
  cohort: ObservedSession[], sessions: ObservedSession[], unit: BehavioralFilters["unit"], to: number, until: number,
) {
  const groups = new Map<string, { visitor: string; events: FunnelEvent[] }>();
  const selected = new Set(cohort);
  const key = (session: ObservedSession) => unit === "session" ? `${session.visitor}/${session.session}` : session.visitor;
  for (const session of cohort) groups.set(key(session), { visitor: session.visitor, events: [] });
  for (const session of unit === "session" ? cohort : sessions) {
    const group = groups.get(key(session));
    if (!group) continue;
    for (const event of session.events) {
      if (event.at >= until) break;
      group.events.push({ event, canEnter: selected.has(session) && event.at < to });
    }
  }
  for (const group of groups.values()) group.events.sort((a, b) => a.event.at - b.event.at);
  return [...groups.values()];
}

export function reportFunnels(
  source: BehavioralSource, cohort: ObservedSession[], sessions: ObservedSession[], filters: BehavioralFilters,
) {
  const windowMs = filters.hours * 3_600_000;
  const until = Math.min(source.cutoff, source.to + windowMs);
  const groups = groupEvents(cohort, sessions, filters.unit, source.to, until);
  return Object.entries(funnels).map(([id, { label, steps }]) => {
    const restricted = id === "rsvp" && definesRsvpOutcome(filters.segment);
    const rows = restricted ? [] : groups.map(group => ({ ...group, matches: matchFunnel(group.events, steps, windowMs) }));
    const entry = rows.filter(row => row.matches.steps[0]);
    const open = groupCount(entry, entry.filter(row => row.matches.lastEntry! + windowMs >= source.cutoff));
    let previous = rows;
    let previousCount: Metric = value(rows.length);
    const counts = steps.map((step, index) => {
      const reached = previous.filter(row => row.matches.steps[index]);
      const count = restricted ? unavailable : previousCount.state === "ok" ? groupCount(previous, reached) : suppressed;
      const dropoff = index === 0 || restricted ? unavailable : previousCount.state === "ok" && count.state === "ok"
        ? value(previousCount.value - count.value) : suppressed;
      const time = index > 0 && count.state === "ok"
        ? protectedQuantiles(previous, reached, row => row.matches.steps[index]!.at - row.matches.steps[index]!.previous!.at).median
        : count.state === "ok" ? unavailable : count;
      const rate = index === 0 ? unavailable : ratio(count, previousCount);
      const dropRate = index === 0 ? unavailable : ratio(dropoff, previousCount);
      previous = reached;
      previousCount = count;
      return { label: step.label, count, dropoff, rate, dropRate, time };
    });
    const entered = counts[0].count;
    const safeOverall = safeSplit(entry, previous) && counts.every(step => step.count.state === "ok");
    return {
      id, label, restricted, steps: counts, entered, open: entered.state === "ok" ? open : entered,
      conversion: restricted ? unavailable : safeOverall ? ratio(counts[counts.length - 1].count, entered) : suppressed,
    };
  });
}

export type FunnelReport = ReturnType<typeof reportFunnels>[number];
