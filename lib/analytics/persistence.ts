import "server-only";
import { queryValue } from "@/lib/db";
import type { AnalyticsDevice, BrowserEvent } from "./events";

export async function insertBrowserEvents(events: BrowserEvent[], device: AnalyticsDevice): Promise<number | null> {
  const result = await queryValue("select pesca.ingest_analytics_events($1::jsonb, $2) as value", [
    JSON.stringify(events), device,
  ]);
  if (result === null || typeof result === "number") return result;
  throw new Error("Unexpected analytics ingestion result");
}
