"use client";

import {
  ACTIVITY_INTERVAL_MS,
  ANALYTICS_BATCH_SIZE,
  ANALYTICS_BODY_BYTES,
  browserEventSchema,
  invitationSections,
  sessionEventKey,
  trackEventSection,
  type AnalyticsIdentity,
  type BrowserEvent,
  type InvitationSection,
  type TrackEventInput,
} from "./events";
import {
  ANALYTICS_IDENTITY_KEY,
  ANALYTICS_PREFERENCE_COOKIE,
  ANALYTICS_PREFERENCE_SECONDS,
  parsePreference,
  parseStoredIdentity,
  renewIdentity,
  sessionIdleMs,
  type AnalyticsPreference,
} from "./identity";
import { deliveryRetryDelay } from "./delivery";
import { createSectionTracker, currentInvitationSection } from "./section-tracking";

const PREFERENCE_CHANGE = "pesca-analytics-preference";
const SESSION_EVENTS_KEY = "pesca_analytics_session_events_v1";
const SAMPLE_MS = ACTIVITY_INTERVAL_MS;
const ENGAGEMENT_IDLE_MS = 60_000;
const SESSION_IDLE_MS = sessionIdleMs(process.env.NEXT_PUBLIC_ANALYTICS_SESSION_IDLE_MINUTES);
const queue: BrowserEvent[] = [];
const deliveries = new Set<AbortController>();
type Batch = { eventId: string; body: string; attempt: number; expiresAt: number; retryAt: number };
const retries: Batch[] = [];
let consentGeneration = 0;
let throttledUntil = 0;
let flushTimer: number | undefined;
let pageViewed = false;
let invitationEventId: string | undefined;
let staleEvent = false;

export function getAnalyticsPreference(): AnalyticsPreference | null {
  if (typeof document === "undefined") return null;
  try {
    const prefix = `${ANALYTICS_PREFERENCE_COOKIE}=`;
    const cookie = document.cookie.split(";").map(item => item.trim())
      .find(item => item.startsWith(prefix));
    return parsePreference(cookie?.slice(prefix.length));
  } catch {
    return null;
  }
}

export function subscribeAnalyticsPreference(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === ANALYTICS_PREFERENCE_COOKIE && event.newValue === "deny") {
      clearPendingEvents();
    }
    if (event.key === ANALYTICS_PREFERENCE_COOKIE || event.key === null) callback();
  };
  window.addEventListener(PREFERENCE_CHANGE, callback);
  window.addEventListener("storage", onStorage);
  window.addEventListener("focus", callback);
  document.addEventListener("visibilitychange", callback);
  return () => {
    window.removeEventListener(PREFERENCE_CHANGE, callback);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("focus", callback);
    document.removeEventListener("visibilitychange", callback);
  };
}

export function setAnalyticsPreference(preference: AnalyticsPreference) {
  try {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${ANALYTICS_PREFERENCE_COOKIE}=${preference}; Path=/; SameSite=Lax; Max-Age=${ANALYTICS_PREFERENCE_SECONDS}${secure}`;
  } catch {
    // The caller checks whether the browser saved the choice.
  }
  if (preference === "deny") {
    clearPendingEvents();
    try {
      localStorage.removeItem(ANALYTICS_IDENTITY_KEY);
      localStorage.removeItem(SESSION_EVENTS_KEY);
    } catch {
      // An unavailable store cannot provide IDs for new events.
    }
  }
  if (getAnalyticsPreference() !== preference) return false;
  try {
    // The cookie is authoritative. This value only notifies other open tabs.
    localStorage.setItem(ANALYTICS_PREFERENCE_COOKIE, preference);
  } catch {
    // Other tabs still recheck the cookie on activity, focus and visibility changes.
  }
  window.dispatchEvent(new Event(PREFERENCE_CHANGE));
  return true;
}

function renewBrowserIdentity(onceKey?: string) {
  if (!invitationEventId || staleEvent || getAnalyticsPreference() !== "allow") return;
  try {
    const stored = currentIdentity();
    const identity = renewIdentity(stored, Date.now(), SESSION_IDLE_MS, () => crypto.randomUUID());
    const prefix = `${identity.sessionId}|`;
    const markers = onceKey ? localStorage.getItem(SESSION_EVENTS_KEY) : null;
    const previous = markers?.startsWith(prefix) ? markers.slice(prefix.length).split("|") : [];
    if (onceKey && previous.includes(onceKey)) return;
    localStorage.setItem(ANALYTICS_IDENTITY_KEY, JSON.stringify({ ...identity, eventId: invitationEventId }));
    if (getAnalyticsPreference() !== "allow") {
      localStorage.removeItem(ANALYTICS_IDENTITY_KEY);
      return;
    }
    return {
      identity: { visitorId: identity.visitorId, sessionId: identity.sessionId },
      mark: onceKey ? () => {
        const latest = localStorage.getItem(SESSION_EVENTS_KEY);
        const existing = latest?.startsWith(prefix) ? latest : `${prefix}${previous.join("|")}`;
        localStorage.setItem(SESSION_EVENTS_KEY, existing === prefix ? `${prefix}${onceKey}` : `${existing}|${onceKey}`);
      } : undefined,
    };
  } catch {
    // Analytics stays optional when storage or secure random identifiers are unavailable.
  }
}

function currentIdentity() {
  try {
    const stored = parseStoredIdentity(localStorage.getItem(ANALYTICS_IDENTITY_KEY));
    return stored?.eventId === invitationEventId ? stored : undefined;
  } catch {
    // A malformed entry is replaced when the next event is tracked.
  }
}

export function getAnalyticsIdentity(eventId: string): AnalyticsIdentity | undefined {
  if (eventId === invitationEventId) return renewBrowserIdentity()?.identity;
}

function clearPendingEvents() {
  window.clearTimeout(flushTimer);
  flushTimer = undefined;
  queue.length = 0;
  retries.length = 0;
  throttledUntil = 0;
  consentGeneration++;
  for (const delivery of deliveries) delivery.abort();
}

function scheduleFlush() {
  if (flushTimer !== undefined || deliveries.size > 0 || (!queue.length && !retries.length)) return;
  const now = performance.now();
  const nextBatch = queue.length ? now : Math.min(...retries.map(batch => batch.retryAt));
  flushTimer = window.setTimeout(flush, Math.max(750, nextBatch - now, throttledUntil - now));
}

function takeBatch(now: number): Batch | undefined {
  for (let index = retries.length - 1; index >= 0; index--) {
    if (retries[index].expiresAt <= now) retries.splice(index, 1);
  }
  const ready = retries.findIndex(batch => batch.retryAt <= now);
  if (ready >= 0) return retries.splice(ready, 1)[0];
  if (!queue.length || !invitationEventId) return;

  const encoder = new TextEncoder();
  const events: string[] = [];
  let bytes = 13;
  for (const event of queue) {
    const serialized = JSON.stringify(event);
    bytes += encoder.encode(serialized).length + 1;
    if (bytes > ANALYTICS_BODY_BYTES && events.length) break;
    events.push(serialized);
  }
  queue.splice(0, events.length);
  const body = `{"events":[${events.join(",")}]}`;
  return { eventId: invitationEventId, body, attempt: 1, expiresAt: now + 5 * 60_000, retryAt: now };
}

function flush(background = false) {
  window.clearTimeout(flushTimer);
  flushTimer = undefined;
  if (getAnalyticsPreference() !== "allow") {
    clearPendingEvents();
    return;
  }
  if (deliveries.size >= (background ? 2 : 1)) return;
  const now = performance.now();
  const batch = now >= throttledUntil ? takeBatch(now) : undefined;
  if (!batch) {
    scheduleFlush();
    return;
  }

  const generation = consentGeneration;
  const delivery = new AbortController();
  deliveries.add(delivery);
  const timeout = window.setTimeout(() => delivery.abort(), 5000);

  const retry = (status?: number, retryAfter: string | null = null) => {
    if (generation !== consentGeneration || getAnalyticsPreference() !== "allow") return;
    const time = performance.now();
    const delay = deliveryRetryDelay(batch.attempt, status, retryAfter, Date.now(), Math.random());
    if (status === 429) throttledUntil = Math.max(throttledUntil, time + (delay ?? 60_000));
    if (delay !== null && retries.length < 2 && time + delay < batch.expiresAt) {
      retries.push({ ...batch, attempt: batch.attempt + 1, retryAt: time + delay });
    }
  };

  void fetch("/api/analytics/events", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-event-id": batch.eventId },
    body: batch.body,
    keepalive: true,
    credentials: "same-origin",
    referrerPolicy: "no-referrer",
    signal: delivery.signal,
  }).then(
    response => {
      if (response.status === 409 && batch.eventId === invitationEventId) {
        staleEvent = true;
        clearPendingEvents();
        return;
      }
      retry(response.status, response.headers.get("Retry-After"));
    },
    () => retry(),
  ).finally(() => {
    window.clearTimeout(timeout);
    deliveries.delete(delivery);
    scheduleFlush();
  });
}

function trackEvent(...[name, properties, target]: TrackEventInput): boolean {
  if (typeof window === "undefined" || window.location.pathname !== "/") return false;
  if (queue.length >= ANALYTICS_BATCH_SIZE) return false;
  const section = trackEventSection(name, target);
  const context = renewBrowserIdentity(sessionEventKey(name, section));
  if (!context) return false;
  try {
    const event = browserEventSchema.safeParse({
      ...context.identity,
      id: crypto.randomUUID(),
      name,
      properties,
      ...(section ? { section } : {}),
      occurredAt: new Date().toISOString(),
      pagePath: "/",
      version: name === "session_activity" && "intervals" in properties ? 2 : 1,
    });
    if (!event.success) return false;
    queue.push(event.data);
    scheduleFlush();
    context.mark?.();
    return true;
  } catch {
    return false;
  }
}

export function trackEventFor(eventId: string, ...input: TrackEventInput): boolean {
  return eventId === invitationEventId && trackEvent(...input);
}

export function startInvitationAnalytics(eventId: string) {
  if (eventId !== invitationEventId) {
    clearPendingEvents();
    invitationEventId = eventId;
    staleEvent = false;
    pageViewed = false;
  }
  let active = false;
  let sampledAt = performance.now();
  let lastInteraction = sampledAt;
  let section: InvitationSection | undefined;
  let session = currentIdentity()?.sessionId;
  const spans: { start: number; end: number; section?: InvitationSection }[] = [];

  function capture(now: number) {
    const start = Math.round(sampledAt);
    const end = Math.round(Math.min(now, lastInteraction + ENGAGEMENT_IDLE_MS));
    sampledAt = now;
    if (!active || end <= start || now - start > 2 * SAMPLE_MS) return;
    const previous = spans.at(-1);
    if (previous?.end === start && previous.section === section) previous.end = end;
    else spans.push({ start, end, section });
    if (spans.length === 16) publish(now);
  }

  function publish(now: number) {
    if (!spans.length) return;
    const end = Math.round(now);
    const intervals = spans.splice(0).flatMap(span => {
      const fromMs = Math.min(ACTIVITY_INTERVAL_MS, end - span.start);
      const toMs = end - span.end;
      return fromMs > toMs ? [{ fromMs, toMs, ...(span.section ? { section: span.section } : {}) }] : [];
    });
    if (getAnalyticsPreference() !== "allow") return;
    const stored = currentIdentity();
    if (!stored || stored.sessionId !== session || Date.now() - stored.lastActivityAt >= SESSION_IDLE_MS) return;
    const activeSeconds = Math.floor(intervals.reduce((sum, span) => sum + span.fromMs - span.toMs, 0) / 1000);
    if (intervals.length) trackEvent("session_activity", { activeSeconds, intervals });
  }

  function sample(now: number) {
    capture(now);
    publish(now);
  }

  function view(target: InvitationSection, returning: boolean) {
    const first = trackEvent("section_viewed", {}, target);
    if (target === "presenca") trackEvent("rsvp_section_viewed", {});
    if (first || !returning || getAnalyticsPreference() !== "allow") return;
    const stored = currentIdentity();
    try {
      const marker = localStorage.getItem(SESSION_EVENTS_KEY)?.split("|");
      if (marker && marker[0] === stored?.sessionId && marker?.includes(`section_viewed:${target}`)) {
        trackEvent("section_revisited", {}, target);
      }
    } catch {
      // A revisit requires an observed first exposure.
    }
  }

  const tracker = createSectionTracker(view, target => {
    capture(performance.now());
    section = target;
  });

  function syncSession() {
    const before = session;
    session = getAnalyticsIdentity(eventId)?.sessionId;
    if (session !== before) {
      spans.length = 0;
      if (section && session) view(section, false);
    }
  }

  function sync() {
    const now = performance.now();
    const allowed = getAnalyticsPreference() === "allow";
    const visible = document.visibilityState === "visible";
    const nextActive = allowed && visible && document.hasFocus();
    if (!allowed) {
      clearPendingEvents();
      spans.length = 0;
    }
    if (active && !nextActive) sample(now);
    if (allowed && visible && !pageViewed) pageViewed = trackEvent("page_viewed", {});
    if (!active && nextActive) {
      syncSession();
      sampledAt = now;
      lastInteraction = now;
    }
    active = nextActive;
    tracker.sync(visible, allowed);
    if (!visible) flush(true);
  }

  function markInteraction(event: Event) {
    if (!active || !event.isTrusted) return;
    const now = performance.now();
    if (now - lastInteraction >= ENGAGEMENT_IDLE_MS) {
      sample(now);
      syncSession();
    }
    lastInteraction = now;
  }

  function invitationLink(event: MouseEvent) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey ||
        event.altKey || getAnalyticsPreference() !== "allow" || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLElement>("a[data-analytics-link]")?.dataset.analyticsLink;
    if (link === "calendar") trackEvent("calendar_clicked", {});
    if (link === "map") trackEvent("map_clicked", {});
    const target = invitationSections.find(candidate => candidate === link);
    if (target) {
      const currentSection = currentInvitationSection();
      trackEvent("navigation_clicked", { source: "invitation", ...(currentSection ? { currentSection } : {}) }, target);
    }
  }

  function hide() {
    sample(performance.now());
    active = false;
    tracker.sync(false, getAnalyticsPreference() === "allow");
    flush(true);
  }

  const unsubscribe = subscribeAnalyticsPreference(sync);
  const inputEvents = ["pointerdown", "keydown", "wheel", "touchstart"];
  for (const event of inputEvents) {
    window.addEventListener(event, markInteraction, { capture: true, passive: true });
  }
  window.addEventListener("blur", sync);
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", sync);
  document.addEventListener("click", invitationLink);
  const interval = window.setInterval(() => sample(performance.now()), SAMPLE_MS);
  sync();

  return () => {
    unsubscribe();
    for (const event of inputEvents) window.removeEventListener(event, markInteraction, true);
    window.removeEventListener("blur", sync);
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("pageshow", sync);
    document.removeEventListener("click", invitationLink);
    window.clearInterval(interval);
    active = false;
    tracker.sync(false, false);
  };
}
