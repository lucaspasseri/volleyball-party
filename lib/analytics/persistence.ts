import "server-only";
import { queryEventValue, StaleEventError } from "@/lib/db";
import type { AnalyticsDevice, BrowserEvent } from "./events";

export async function insertBrowserEvents(eventId: string, events: BrowserEvent[], device: AnalyticsDevice): Promise<number | null> {
  const result = await queryEventValue(eventId, "select pesca.ingest_analytics_events($1::jsonb, $2) as value", [
    JSON.stringify(events), device,
  ], true).catch(error => {
    if (error instanceof StaleEventError) return -1;
    throw error;
  });
  if (result === null || typeof result === "number") return result;
  throw new Error("Unexpected analytics ingestion result");
}
