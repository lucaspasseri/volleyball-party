"use client";

import { useEffect, type RefObject } from "react";
import { getAnalyticsPreference, subscribeAnalyticsPreference } from "./client";

import { exposureThreshold, minimumVisibleMs } from "./section-tracking";
export { currentInvitationSection, exposureThreshold } from "./section-tracking";

function observeExposure(target: HTMLElement, view: () => void) {
  if (typeof IntersectionObserver === "undefined") return;
  let observer: IntersectionObserver | undefined;
  let resize: ResizeObserver | undefined;
  let timer: number | undefined;
  let threshold: number | undefined;

  function clearTimer() {
    window.clearTimeout(timer);
    timer = undefined;
  }
  function qualifying(entry: IntersectionObserverEntry) {
    return entry.isIntersecting && entry.intersectionRatio >= threshold!;
  }
  function configure() {
    const next = exposureThreshold(target.getBoundingClientRect().height, document.documentElement.clientHeight);
    if (threshold === next) return;
    threshold = next;
    clearTimer();
    observer?.disconnect();
    observer = new IntersectionObserver(entries => {
      const latest = entries[entries.length - 1];
      if (!qualifying(latest)) {
        clearTimer();
        return;
      }
      // A below-threshold sample in this batch also interrupts the dwell time.
      if (entries.some(entry => !qualifying(entry))) clearTimer();
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        if (document.visibilityState === "visible" &&
            !observer?.takeRecords().some(entry => !qualifying(entry))) view();
      }, minimumVisibleMs);
    }, { threshold: [next] });
    observer.observe(target);
  }
  function stop() {
    clearTimer();
    observer?.disconnect();
    observer = undefined;
    resize?.disconnect();
    resize = undefined;
    threshold = undefined;
    window.removeEventListener("resize", configure);
  }
  function sync() {
    if (getAnalyticsPreference() !== "allow" || document.visibilityState !== "visible") {
      stop();
    } else if (!observer) {
      configure();
      if (typeof ResizeObserver !== "undefined") {
        resize = new ResizeObserver(configure);
        resize.observe(target);
      }
      window.addEventListener("resize", configure);
    }
  }

  const unsubscribe = subscribeAnalyticsPreference(sync);
  sync();
  return () => {
    unsubscribe();
    stop();
  };
}

export function useExposure(ref: RefObject<HTMLElement | null>, view: () => void) {
  useEffect(() => {
    if (ref.current) return observeExposure(ref.current, view);
  }, [ref, view]);
}
