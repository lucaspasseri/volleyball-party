import type { InvitationSection } from "../events";
import { eventLabels } from "../reporting/metrics";
import type { BehavioralFilters } from "./filters";
import { groupCount, ratio, safeGroup, safeSplit, suppressed, value } from "./privacy";
import type { ObservedSession } from "./sessions";
import type { BehavioralEvent } from "./source";

export const stageLabels = {
  invitation: "Convite",
  details: "Detalhes da festa",
  location: "Local",
  rsvp: "Presença",
  list: "Lista de presença",
  playground: "Figurinhas",
  completed: "Resposta salva",
  ended: "Sessão expirada",
  other: "Outros percursos",
} as const;
export type Stage = keyof typeof stageLabels;
const sectionStages: Record<InvitationSection, Stage> = {
  inicio: "invitation", quando: "details", onde: "location", como: "details", presenca: "rsvp", expectativas: "details",
};

export function stageFor(event: Pick<BehavioralEvent, "name" | "section">): Stage | undefined {
  const { name, section } = event;
  if (name === "session_activity" || name === "navigation_clicked") return;
  if (name === "page_viewed") return "invitation";
  if (name === "rsvp_completed") return "completed";
  if (name.startsWith("confirmation_list_")) return "list";
  if (name.startsWith("playground_") || name.startsWith("sticker_")) return "playground";
  return section ? sectionStages[section] : undefined;
}

export function toTimeline(events: Pick<BehavioralEvent, "name" | "section" | "at">[]) {
  const actions = events.filter(event => event.name !== "session_activity");
  const start = actions[0]?.at ?? 0;
  return actions.map((event, index) => ({
    label: eventLabels[event.name], section: event.section, stage: stageFor(event),
    timeMs: event.at - start, gapMs: event.at - (actions[index - 1]?.at ?? start),
  }));
}

function stagesFor(session: ObservedSession) {
  const stages: Stage[] = [];
  for (const event of session.events) {
    const stage = stageFor(event);
    if (stage && stage !== stages.at(-1)) stages.push(stage);
  }
  return stages;
}

type Path = { stages: Stage[]; rows: ObservedSession[] };

function groupPaths(rows: { path: Stage[]; session: ObservedSession }[], depth: number) {
  const groups = new Map<string, Path>();
  for (const { path, session } of rows) {
    const visible = path.slice(0, depth);
    const key = visible.join("/");
    const group = groups.get(key) ?? { stages: visible, rows: [] };
    group.rows.push(session);
    groups.set(key, group);
  }
  const ordered = [...groups.values()].sort((a, b) => b.rows.length - a.rows.length || a.stages.join("/").localeCompare(b.stages.join("/")));
  const base = rows.map(row => row.session);
  const published = ordered.filter(path => safeSplit(base, path.rows)).slice(0, 8);
  const shown = new Set(published);
  const other = ordered.filter(path => !shown.has(path)).flatMap(path => path.rows);
  if (other.length && !safeGroup(other)) {
    const removed = published.pop();
    if (removed) other.push(...removed.rows);
  }
  return other.length ? [...published, { stages: ["other"] as Stage[], rows: other }] : published;
}

export function reportJourneys(cohort: ObservedSession[], { unit, depth }: BehavioralFilters) {
  const seen = new Set<string>();
  const rows = cohort.flatMap(session => {
    const stages = stagesFor(session);
    if (!stages.length || (unit === "visitor" && seen.has(session.visitor))) return [];
    seen.add(session.visitor);
    return [{ session, stages, path: session.expired ? [...stages, "ended" as const] : stages }];
  });
  const base = rows.map(row => row.session);
  const measured = unit === "session" ? groupCount(cohort, base)
    : safeGroup(base) && safeGroup(cohort.filter(row => !seen.has(row.visitor))) ? value(base.length) : suppressed;
  const groups = measured.state === "ok" ? groupPaths(rows, depth) : [];
  const visible = groups.filter(path => safeSplit(base, path.rows));
  const paths = visible.map(path => ({
    stages: path.stages, count: path.rows.length, share: path.rows.length / rows.length,
    converted: groupCount(path.rows, path.rows.filter(session => session.converted)),
    noConversion: groupCount(path.rows, path.rows.filter(session => !session.converted)),
  }));
  const stages = Object.keys(stageLabels).filter(stage => stage !== "other" && stage !== "ended") as Stage[];
  const distribution = (match: (row: typeof rows[number], stage: Stage) => boolean) => stages.map(stage => ({
    stage,
    count: measured.state === "ok" ? groupCount(base, rows.filter(row => match(row, stage)).map(row => row.session)) : suppressed,
  })).sort((a, b) => (b.count.state === "ok" ? b.count.value : -1) - (a.count.state === "ok" ? a.count.value : -1));
  return {
    paths, measured, depth,
    entries: distribution((row, stage) => row.stages[0] === stage),
    last: distribution((row, stage) => row.stages.at(-1) === stage),
    exits: distribution((row, stage) => row.session.expired && row.stages.at(-1) === stage),
    length: [1, 2, 3, 4, 5, 6].map(length => ({
      length,
      count: measured.state === "ok" ? groupCount(base,
        rows.filter(row => (length === 6 ? row.stages.length >= length : row.stages.length === length)).map(row => row.session)) : suppressed,
    })),
    returns: measured.state === "ok"
      ? ratio(groupCount(base, rows.filter(({ stages }) => new Set(stages).size < stages.length).map(row => row.session)), value(rows.length))
      : suppressed,
  };
}

export type JourneyReport = ReturnType<typeof reportJourneys>;
