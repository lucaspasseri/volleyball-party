import { invitationSections } from "../events";
import { definesRsvpOutcome, type BehavioralFilters } from "./filters";
import { reportFunnels } from "./funnels";
import { reportJourneys } from "./journeys";
import {
  groupCount, missing, noCoverage, protectedQuantiles, ratio, safeGroup, safeSplit, suppressed, unavailable, value, visitors,
} from "./privacy";
import { matchesSegment, meaningfulInteraction, playgroundInteraction, sessionize, type ObservedSession } from "./sessions";
import type { BehavioralSource } from "./source";

const withConversion = (session: ObservedSession) => session.converted !== undefined;
const listActivity = (session: ObservedSession) => session.events.some(event => event.name.startsWith("confirmation_list_"));
const rsvpActivity = (session: ObservedSession) => session.events.some(event => event.name.startsWith("rsvp_") && event.name !== "rsvp_section_viewed");

function returningVisitors(rows: ObservedSession[]) {
  const visitorRows = [...new Map(rows.map(row => [row.visitor, row])).values()];
  const returning = new Set(rows.filter(row => row.returning).map(row => row.visitor));
  const visitorCount = value(visitorRows.length);
  const returningCount = groupCount(visitorRows, visitorRows.filter(row => returning.has(row.visitor)));
  return { visitors: visitorCount, returning: returningCount, returningRate: ratio(returningCount, visitorCount) };
}

function conversionMetrics(rows: ObservedSession[]) {
  const eligible = rows.filter(row => row.events.some(event => event.name !== "rsvp_completed"));
  const denominator = groupCount(rows, eligible);
  const converted = denominator.state === "ok" ? groupCount(eligible, eligible.filter(withConversion)) : denominator;
  return { converted, conversionEligible: denominator, conversionRate: ratio(converted, denominator) };
}

function overview(rows: ObservedSession[], outcomeFiltered: boolean) {
  const count = value(rows.length);
  const engaged = groupCount(rows, rows.filter(row => row.summary.engaged));
  const conversion = conversionMetrics(rows);
  const attendanceKnown = rows.filter(row => row.converted && row.converted.attendance !== null);
  const attendance = attendanceKnown.length
    ? groupCount(attendanceKnown, attendanceKnown.filter(row => row.converted?.attendance === true))
    : rows.some(withConversion) ? noCoverage : missing;
  const elapsed = protectedQuantiles(rows, rows, row => row.last - row.start);
  const active = protectedQuantiles(rows, rows.filter(row => row.summary.sampled), row => row.summary.activeMs);
  const interactions = protectedQuantiles(rows, rows, row => row.summary.interactions, true);
  const sections = protectedQuantiles(rows, rows, row => row.summary.viewed.size, true);
  return {
    sessions: count, ...returningVisitors(rows),
    engaged, engagementRate: ratio(engaged, count), ...conversion,
    conversionRate: outcomeFiltered ? unavailable : conversion.conversionRate,
    attending: safeSplit(rows.filter(withConversion), attendanceKnown) ? attendance : suppressed,
    attendanceObserved: groupCount(rows.filter(withConversion), attendanceKnown),
    expired: groupCount(rows, rows.filter(row => row.expired)),
    ongoing: groupCount(rows, rows.filter(row => !row.expired)),
    sampled: groupCount(rows, rows.filter(row => row.summary.sampled)),
    elapsed, active, interactions: interactions.mean, sections: sections.mean,
    playground: groupCount(rows, rows.filter(row => row.summary.playground > 0)),
    list: groupCount(rows, rows.filter(listActivity)),
    rsvp: groupCount(rows, rows.filter(rsvpActivity)),
  };
}

function reportSections(rows: ObservedSession[]) {
  const viewers = [...new Map(rows.map(row => [row.visitor, row])).values()];
  return invitationSections.map(section => {
    const seen = rows.filter(row => row.summary.viewed.has(section));
    const viewerIds = new Set(seen.map(row => row.visitor));
    const reach = groupCount(viewers, viewers.filter(row => viewerIds.has(row.visitor)));
    const covered = rows.filter(row => row.attributed);
    const timed = covered.filter(row => row.summary.dwell.has(section));
    const time = !covered.length ? noCoverage : safeSplit(rows, covered) && safeSplit(covered, timed)
      ? value(timed.reduce((total, row) => total + row.summary.dwell.get(section)!, 0)) : suppressed;
    const viewingSamples = seen.filter(row => row.attributed);
    const viewingGroupSafe = safeSplit(rows, seen);
    const active = !viewingGroupSafe ? { mean: suppressed, median: suppressed }
      : seen.length && !viewingSamples.length ? { mean: noCoverage, median: noCoverage }
      : protectedQuantiles(seen, viewingSamples, row => row.summary.dwell.get(section) ?? 0, true);
    const revisit = (row: ObservedSession) => row.events.filter(event => event.name === "section_revisited" && event.section === section).length;
    const observed = seen.filter(row => row.attributed || revisit(row) > 0);
    const revisited = observed.filter(row => revisit(row) > 0);
    const revisits = !viewingGroupSafe ? suppressed : !observed.length ? seen.length ? noCoverage : missing
      : safeSplit(seen, observed) && safeSplit(observed, revisited)
      ? value(revisited.reduce((total, row) => total + revisit(row), 0)) : suppressed;
    const actions = (row: ObservedSession) => row.events.filter(event => event.section === section && meaningfulInteraction(event)).length;
    const interacted = rows.filter(row => actions(row) > 0);
    return {
      section, reach: ratio(reach, value(viewers.length)), viewers: reach, sessions: groupCount(rows, seen),
      time, active, measured: viewingGroupSafe ? groupCount(seen, viewingSamples) : suppressed, revisits,
      revisiting: !viewingGroupSafe || !observed.length ? revisits : ratio(groupCount(observed, revisited), groupCount(seen, observed)),
      interactions: safeSplit(rows, interacted) ? value(interacted.reduce((total, row) => total + actions(row), 0)) : suppressed,
    };
  });
}

function phase(rows: ObservedSession[], side: "before" | "after") {
  const eligible = rows.filter(row => row[side]);
  const engaged = eligible.filter(row => row[side]!.sampled);
  const active = protectedQuantiles(rows, engaged, row => row[side]!.activeMs).mean;
  const interactions = protectedQuantiles(rows, eligible, row => row[side]!.interactions, true).mean;
  const sections = protectedQuantiles(rows, eligible, row => row[side]!.viewed.size, true).mean;
  return { active, interactions, sections };
}

function compare(rows: ObservedSession[], filters: BehavioralFilters) {
  const segments = [filters.compareA, filters.compareB];
  const [a, b] = segments.map(segment => rows.filter(row => matchesSegment(row, segment)));
  const aSet = new Set(a);
  const bSet = new Set(b);
  const comparable = safeGroup(a.filter(row => !bSet.has(row))) && safeGroup(b.filter(row => !aSet.has(row))) &&
    safeGroup(a.filter(row => bSet.has(row)));
  return segments.map((segment, index) => {
    const group = index === 0 ? a : b;
    const permitted = comparable && safeSplit(rows, group);
    const outcome = definesRsvpOutcome(segment);
    const converted = group.filter(withConversion);
    const pre = phase(group, "before");
    const conversion = conversionMetrics(group);
    return {
      segment, status: permitted ? "ok" as const : "suppressed" as const,
      data: permitted ? {
        sessions: value(group.length), visitors: value(visitors(group)),
        returningRate: returningVisitors(group).returningRate,
        conversionRate: outcome ? unavailable : conversion.conversionRate,
        converted: outcome ? unavailable : conversion.converted,
        playground: ratio(groupCount(group, group.filter(row => row.before.playground > 0)), value(group.length)),
        ...pre,
        after: outcome && safeSplit(group, converted) && converted.length ? phase(converted, "after") : null,
      } : null,
    };
  });
}

type Bucket = { starters: ObservedSession[]; converted: ObservedSession[]; playground: Map<ObservedSession, number> };

function temporal(source: BehavioralSource, rows: ObservedSession[]) {
  const buckets: Bucket[] = source.buckets.map(() => ({ starters: [], converted: [], playground: new Map() }));
  function bucketAt(at: number) {
    if (at < source.from || at >= source.to) return;
    let low = 0;
    let high = source.buckets.length;
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2);
      if (source.buckets[middle] <= at) low = middle;
      else high = middle;
    }
    return buckets[low];
  }
  for (const row of rows) {
    bucketAt(row.start)?.starters.push(row);
    if (row.converted) bucketAt(row.converted.at)?.converted.push(row);
    for (const event of row.events) {
      if (!playgroundInteraction(event)) continue;
      const bucket = bucketAt(event.at);
      if (bucket) bucket.playground.set(row, (bucket.playground.get(row) ?? 0) + 1);
    }
  }
  return buckets.map(({ starters, converted, playground }, index) => {
    const at = source.buckets[index];
    const keys = [...playground.keys()];
    const future = at >= source.cutoff;
    const show = safeSplit(rows, starters);
    return {
      at, sessions: future ? missing : groupCount(rows, starters),
      engaged: future ? missing : show ? groupCount(starters, starters.filter(row => row.summary.engaged)) : suppressed,
      converted: future ? missing : groupCount(rows, converted),
      playground: future ? missing : safeSplit(rows, keys) ? value([...playground.values()].reduce((sum, count) => sum + count, 0)) : suppressed,
      active: future ? missing : show ? protectedQuantiles(starters, starters.filter(row => row.summary.sampled), row => row.summary.activeMs).mean : suppressed,
    };
  });
}

function diagnostics(rows: ObservedSession[]) {
  return {
    attributed: groupCount(rows, rows.filter(row => row.attributed)),
    classifiedDevice: groupCount(rows, rows.filter(row => row.knownDevice)),
    attendanceKnown: groupCount(rows, rows.filter(row => row.converted && row.converted.attendance !== null)),
    afterExpiry: groupCount(rows, rows.filter(row => row.remainder.length)),
    delayed: groupCount(rows, rows.filter(row => row.events.some(event => event.ingestedAt - event.at > 5 * 60_000))),
    clockSkew: groupCount(rows, rows.filter(row => row.events.some(event => event.at - event.ingestedAt > 60_000))),
    noEarlierSubmit: groupCount(rows, rows.filter(row => row.unsequenced)),
  };
}

export function buildBehavioralReport(source: BehavioralSource, filters: BehavioralFilters, idleMs: number) {
  const sessions = sessionize(source, idleMs);
  const base = sessions.filter(row => row.start < source.to);
  const byDevice = base.filter(row => filters.device === "all" || row.device === filters.device);
  const byVisitor = byDevice.filter(row => filters.visitor === "all" || row.returning === (filters.visitor === "returning"));
  const cohort = byVisitor.filter(row => matchesSegment(row, filters.segment));
  if (!safeSplit(base, byDevice) || !safeSplit(byDevice, byVisitor) || !safeSplit(byVisitor, cohort) || !safeSplit(base, cohort))
    return { status: "suppressed" as const };
  if (!cohort.length) return { status: "empty" as const };
  return {
    status: "ok" as const, cutoff: source.cutoff,
    overview: overview(cohort, definesRsvpOutcome(filters.segment)), sections: reportSections(cohort),
    funnels: reportFunnels(source, cohort, sessions, filters), journeys: reportJourneys(cohort, filters),
    segments: compare(byVisitor, filters), temporal: temporal(source, cohort), diagnostics: diagnostics(cohort),
  };
}

export type BehavioralReport = Extract<ReturnType<typeof buildBehavioralReport>, { status: "ok" }>;
