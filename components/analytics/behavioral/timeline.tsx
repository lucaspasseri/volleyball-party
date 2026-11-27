import { CalendarDays, CircleCheck, List, MapPin, MousePointer2, Send, Sticker, Waves } from "lucide-react";
import { stageLabels, toTimeline } from "@/lib/analytics/behavioral/journeys";
import { sectionLabels } from "@/lib/analytics/reporting/filters";
import type { BehavioralEvent } from "@/lib/analytics/behavioral/source";
import { duration } from "./metric";
import styles from "@/app/admin/analytics/behavioral/behavioral.module.css";

const icons = {
  invitation: Waves, details: CalendarDays, location: MapPin, rsvp: Send, list: List, playground: Sticker,
  completed: CircleCheck,
} as const;

export function SessionTimeline({ actions }: { actions: ReturnType<typeof toTimeline> }) {
  return (
    <ol className={styles.timeline}>
      {actions.map((action, index) => {
        const Icon = action.stage && action.stage in icons ? icons[action.stage as keyof typeof icons] : MousePointer2;
        return <li key={index} style={{ marginTop: index ? Math.min(24, Math.sqrt(action.gapMs / 1000) * 3) : 0 }}>
          <time dateTime={`PT${action.timeMs / 1000}S`}>+{duration(action.timeMs)}</time>
          <span className={styles.timelineIcon}><Icon size={16} aria-hidden="true" /></span>
          <div><strong>{action.label}</strong><small>
            {action.stage ? stageLabels[action.stage] : action.section ? sectionLabels[action.section] : "Navegação"}
            {index > 0 && ` · ${duration(action.gapMs)} desde a ação anterior`}
          </small></div>
        </li>;
      })}
    </ol>
  );
}

const demo: Pick<BehavioralEvent, "name" | "section" | "at">[] = [
  { name: "page_viewed", section: null, at: 0 },
  { name: "section_viewed", section: "quando", at: 3_000 },
  { name: "navigation_clicked", section: "presenca", at: 10_000 },
  { name: "rsvp_section_viewed", section: "presenca", at: 12_000 },
  { name: "confirmation_list_viewed", section: "presenca", at: 14_000 },
  { name: "confirmation_list_revealed", section: "presenca", at: 18_000 },
  { name: "rsvp_started", section: "presenca", at: 28_000 },
  { name: "rsvp_submitted", section: "presenca", at: 39_000 },
  { name: "rsvp_completed", section: "presenca", at: 41_000 },
  { name: "sticker_selected", section: "expectativas", at: 61_000 },
];

export function SyntheticTimeline() {
  return <details className={styles.demo}><summary>Exemplo de sessão fictícia</summary>
    <SessionTimeline actions={toTimeline(demo)} />
  </details>;
}
