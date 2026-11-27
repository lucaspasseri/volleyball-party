"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Menu, X } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Volleyball } from "@/components/illustrations/beach";
import { getAnalyticsPreference, trackEventFor } from "@/lib/analytics/client";
import type { InvitationSection } from "@/lib/analytics/events";
import { currentInvitationSection } from "@/lib/analytics/exposure";

const links = [
  ["quando", "Quando"],
  ["onde", "Onde"],
  ["como", "Como"],
  ["expectativas", "Expectativas"],
] as const;
const mobileLinks = [...links, ["presenca", "Confirmar presença"]] as const;

export function Navigation({ name, eventId }: { name: string; eventId: string }) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const reducedMotion = useReducedMotion();
  function navigate(event: MouseEvent<HTMLAnchorElement>, target: InvitationSection, source: "brand" | "desktop" | "mobile" | "cta") {
    setOpen(false);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (getAnalyticsPreference() !== "allow") return;
    const currentSection = currentInvitationSection();
    trackEventFor(eventId, "navigation_clicked", currentSection ? { source, currentSection } : { source }, target);
  }
  useEffect(() => {
    // Let the browser track a fresh fragment through initial layout changes.
    // Enable smooth scrolling when the visitor starts navigating.
    const enableSmoothScroll = () => {
      document.documentElement.dataset.scrollBehavior = "smooth";
    };
    document.addEventListener("click", enableSmoothScroll, {
      capture: true,
      once: true,
    });
    return () => {
      document.removeEventListener("click", enableSmoothScroll, true);
      delete document.documentElement.dataset.scrollBehavior;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggle.current?.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  return (
    <header className="site-header">
      <div className="nav-shell">
        <a
          href="#inicio"
          className="brand"
          aria-label={`${name}, início`}
          onClick={event => navigate(event, "inicio", "brand")}
        >
          <Volleyball />
          <span>
            {name.toUpperCase()}
            <span className="brand-caption">SOL, SAL E MAIS UM ANO.</span>
          </span>
        </a>
        <nav className="desktop-nav" aria-label="Navegação principal">
          {links.map(([id, label]) => (
            <a key={id} href={`#${id}`} onClick={event => navigate(event, id, "desktop")}>
              {label}
            </a>
          ))}
        </nav>
        <a
          href="#presenca"
          className="button button-small nav-cta"
          onClick={event => navigate(event, "presenca", "cta")}
        >
          Eu vou! <span aria-hidden="true">✳</span>
        </a>
        <button
          ref={toggle}
          className="menu-toggle"
          aria-label={open ? "Fechar menu" : "Abrir menu"}
          aria-expanded={open}
          aria-controls="mobile-nav"
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
      </div>
      <AnimatePresence>
        {open && (
          <motion.nav
            id="mobile-nav"
            aria-label="Navegação móvel"
            className="mobile-nav"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reducedMotion ? { duration: 0 } : undefined}
          >
            {mobileLinks.map(
              ([id, label]) => (
                <a key={id} href={`#${id}`} onClick={event => navigate(event, id, "mobile")}>
                  {label}
                </a>
              ),
            )}
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
