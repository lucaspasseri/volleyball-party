import { invitationSections, type InvitationSection } from "./events";

export const minimumVisibleMs = 600;
export const visibleFraction = 0.5;

export function exposureThreshold(targetHeight: number, viewportHeight: number, fraction = visibleFraction) {
  return targetHeight > 0 ? fraction * Math.min(targetHeight, viewportHeight) / targetHeight : fraction;
}

// Read all six sections together so simultaneous exposure has a single owner.
export function createSectionTracker(
  view: (section: InvitationSection, returning: boolean) => void,
  attribute: (section: InvitationSection | undefined) => void,
) {
  const targets = invitationSections.flatMap(section => {
    const target = document.getElementById(section);
    return target ? [{ section, target, entered: 0, left: 0, shown: false, seen: false }] : [];
  });
  let enabled = false;
  let primary: InvitationSection | undefined;
  let timer = 0;
  let frame = 0;
  const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);

  function measure() {
    if (!enabled) return;
    window.clearTimeout(timer);
    const now = performance.now();
    const height = document.documentElement.clientHeight;
    let next: InvitationSection | undefined;
    let greatest = 0;
    let pending = Infinity;

    for (const state of targets) {
      const { top, bottom, height: targetHeight } = state.target.getBoundingClientRect();
      const visible = Math.max(0, Math.min(bottom, height) - Math.max(top, 0));
      const qualifies = visible > 0 && visible >= visibleFraction * Math.min(targetHeight, height);
      if (!qualifies) {
        state.entered = 0;
        if (state.shown) {
          state.left ||= now;
          const remaining = minimumVisibleMs - (now - state.left);
          if (remaining <= 0) state.shown = false;
          else pending = Math.min(pending, remaining);
        }
        continue;
      }
      state.left = 0;
      state.entered ||= now;
      if (!state.shown) {
        const remaining = minimumVisibleMs - (now - state.entered);
        if (remaining > 0) {
          pending = Math.min(pending, remaining);
          continue;
        }
        view(state.section, state.seen);
        state.shown = true;
        state.seen = true;
      }
      if (visible > greatest) {
        next = state.section;
        greatest = visible;
      }
    }
    if (next !== primary) {
      primary = next;
      attribute(primary);
    }
    if (Number.isFinite(pending)) timer = window.setTimeout(measure, Math.ceil(pending));
  }

  function schedule() {
    if (!enabled || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      measure();
    });
  }

  return {
    sync(visible: boolean, consent: boolean) {
      const track = visible && consent;
      if (track === enabled && consent) return;
      enabled = track;
      if (track) {
        window.addEventListener("scroll", schedule, { passive: true });
        window.addEventListener("resize", schedule, { passive: true });
        for (const { target } of targets) resize?.observe(target);
        measure();
        return;
      }
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      resize?.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      frame = 0;
      primary = undefined;
      attribute(undefined);
      for (const state of targets) {
        state.entered = 0;
        state.left = 0;
        if (!consent) {
          state.shown = false;
          state.seen = false;
        }
      }
    },
  };
}

export function currentInvitationSection() {
  const midpoint = document.documentElement.clientHeight / 2;
  return invitationSections.find(section => {
    const box = document.getElementById(section)?.getBoundingClientRect();
    return box && box.top <= midpoint && box.bottom > midpoint;
  });
}
