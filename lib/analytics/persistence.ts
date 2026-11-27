import "server-only";
import { queryValue } from "@/lib/db";
import type { AnalyticsDevice, BrowserEvent, RsvpCompletedEvent } from "./events";

export async function insertBrowserEvents(events: BrowserEvent[], device: AnalyticsDevice): Promise<number | null> {
  const result = await queryValue("select pesca.ingest_analytics_events($1::jsonb, $2) as value", [
    JSON.stringify(events), device,
  ]);
  if (result === null || typeof result === "number") return result;
  throw new Error("Unexpected analytics ingestion result");
}

export async function insertRsvpCompleted(event: RsvpCompletedEvent, attendanceConfirmed: boolean) {
  await queryValue("select pesca.record_rsvp_completed($1, $2, $3, $4, $5) as value", [
    event.id,
    event.visitorId,
    event.sessionId,
    event.occurredAt,
    attendanceConfirmed,
  ]);
}
