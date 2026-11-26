"use client";

import {
  ACTIVITY_INTERVAL_SECONDS,
  ANALYTICS_BATCH_SIZE,
  ANALYTICS_BODY_BYTES,
  browserEventSchema,
  sessionEventKey,
  trackEventSection,
  type AnalyticsIdentity,
  type BrowserEvent,
  type TrackEventInput,
} from "./events";
import {
  ANALYTICS_IDENTITY_KEY,
  ANALYTICS_PREFERENCE_COOKIE,
  ANALYTICS_PREFERENCE_SECONDS,
  parsePreference,
  renewIdentity,
  sessionIdleMs,
  type AnalyticsPreference,
} from "./identity";

const PREFERENCE_CHANGE = "pesca-analytics-preference";
const SESSION_EVENTS_KEY = "pesca_analytics_session_events_v1";
const SAMPLE_MS = ACTIVITY_INTERVAL_SECONDS * 1000;
const ENGAGEMENT_IDLE_MS = 60_000;
const SESSION_IDLE_MS = sessionIdleMs(process.env.NEXT_PUBLIC_ANALYTICS_SESSION_IDLE_MINUTES);
const queue: BrowserEvent[] = [];
const deliveries = new Set<AbortController>();
let flushTimer: number | undefined;
let pageViewed = false;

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
  if (getAnalyticsPreference() !== "allow") return;
  try {
    const raw = localStorage.getItem(ANALYTICS_IDENTITY_KEY);
    let stored: unknown;
    try {
      stored = raw === null ? undefined : JSON.parse(raw);
    } catch {
      // A malformed entry is replaced with fresh identifiers.
    }
    const identity = renewIdentity(stored, Date.now(), SESSION_IDLE_MS, () => crypto.randomUUID());
    const prefix = `${identity.sessionId}|`;
    const markers = onceKey ? localStorage.getItem(SESSION_EVENTS_KEY) : null;
    const previous = markers?.startsWith(prefix) ? markers.slice(prefix.length).split("|") : [];
    if (onceKey && previous.includes(onceKey)) return;
    localStorage.setItem(ANALYTICS_IDENTITY_KEY, JSON.stringify(identity));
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

export function getAnalyticsIdentity(): AnalyticsIdentity | undefined {
  return renewBrowserIdentity()?.identity;
}

function clearPendingEvents() {
  window.clearTimeout(flushTimer);
  flushTimer = undefined;
  queue.length = 0;
  for (const delivery of deliveries) delivery.abort();
}

function scheduleFlush() {
  if (flushTimer === undefined && deliveries.size === 0 && queue.length > 0) {
    flushTimer = window.setTimeout(flush, 750);
  }
}

function flush(background = false) {
  window.clearTimeout(flushTimer);
  flushTimer = undefined;
  if (getAnalyticsPreference() !== "allow") {
    clearPendingEvents();
    return;
  }
  if (queue.length === 0 || deliveries.size >= (background ? 2 : 1)) return;

  // Leave room for PostgreSQL's JSONB separators as well as the HTTP envelope.
  const batchLimit = ANALYTICS_BODY_BYTES - 1024;
  const encoder = new TextEncoder();
  const events: string[] = [];
  let bytes = 13;
  for (const event of queue) {
    const serialized = JSON.stringify(event);
    bytes += encoder.encode(serialized).length + 1;
    if (bytes > batchLimit && events.length) break;
    events.push(serialized);
  }
  queue.splice(0, events.length);
  const body = `{"events":[${events.join(",")}]}`;
  const delivery = new AbortController();
  deliveries.add(delivery);
  const timeout = window.setTimeout(() => delivery.abort(), 5000);
  void fetch("/api/analytics/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
    credentials: "same-origin",
    referrerPolicy: "no-referrer",
    signal: delivery.signal,
  }).catch(() => {
    // A failed batch is discarded. Interactions never wait for analytics.
  }).finally(() => {
    window.clearTimeout(timeout);
    deliveries.delete(delivery);
    scheduleFlush();
  });
}

export function trackEvent(...[name, properties, target]: TrackEventInput): boolean {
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
      version: 1,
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

export function startInvitationAnalytics() {
  let active = false;
  let sampledAt = performance.now();
  let lastInteraction = sampledAt;

  function sample(now: number) {
    const elapsed = now - sampledAt;
    const engaged = Math.min(now, lastInteraction + ENGAGEMENT_IDLE_MS) - sampledAt;
    sampledAt = now;
    // Skip long gaps when the browser suspended the tab or device.
    if (!active || elapsed > 2 * SAMPLE_MS) return;
    const seconds = Math.min(ACTIVITY_INTERVAL_SECONDS, Math.floor(engaged / 1000));
    if (seconds > 0) trackEvent("session_activity", { activeSeconds: seconds });
  }

  function sync() {
    const now = performance.now();
    const allowed = getAnalyticsPreference() === "allow";
    const visible = document.visibilityState === "visible";
    const nextActive = allowed && visible && document.hasFocus();
    if (!allowed) clearPendingEvents();
    if (active && !nextActive) sample(now);
    if (!active && nextActive) {
      sampledAt = now;
      lastInteraction = now;
    }
    active = nextActive;
    if (allowed && visible && !pageViewed) pageViewed = trackEvent("page_viewed", {});
    if (!visible) flush(true);
  }

  function markInteraction(event: Event) {
    if (!active || !event.isTrusted) return;
    const now = performance.now();
    if (now - lastInteraction >= ENGAGEMENT_IDLE_MS) sample(now);
    lastInteraction = now;
  }

  function hide() {
    sample(performance.now());
    active = false;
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
  const interval = window.setInterval(() => sample(performance.now()), SAMPLE_MS);
  sync();

  return () => {
    unsubscribe();
    for (const event of inputEvents) window.removeEventListener(event, markInteraction, true);
    window.removeEventListener("blur", sync);
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("pageshow", sync);
    window.clearInterval(interval);
  };
}
