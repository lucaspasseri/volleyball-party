import { randomUUID } from "node:crypto";
import type { IngestionObservation } from "./ingestion";

export function analyticsRequestId() {
  return randomUUID();
}

export type AnalyticsReportOperation = "overview" | "behavioral" | "spatial" | "data-studio" | "data-export";

type Operation =
  | ({ operation: "analytics.ingestion" } & Omit<IngestionObservation, "requestId">)
  | { operation: "analytics.report"; report: AnalyticsReportOperation;
      outcome: "ok" | "forbidden" | "unavailable"; queryMs?: number; error?: string }
  | { operation: "analytics.health"; outcome: "ok" | "unavailable"; error?: string }
  | { operation: "analytics.rsvp"; outcome: "inserted" | "duplicate" | "analytics_write" | "missing_configuration" };

export function analyticsError(error: unknown) {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
  if (code === "57014" || code === "55P03" || (error instanceof Error && error.message === "Query read timeout")) return "database_timeout";
  if (code === "23514" || code === "22P02" || code === "22007") return "database_contract";
  if (code === "42883" || code === "42P01" || code === "42501" || code === "PESCA_DB_CONFIGURATION") return "database_configuration";
  if (typeof code === "string" && (code.startsWith("08") ||
    ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "57P01", "53300"].includes(code))) return "database_connection";
  if (error instanceof Error && error.name === "ZodError") return "report_contract";
  return "unclassified";
}

export function analyticsLog(event: Operation, requestId: string, startedAt: number) {
  const level = event.outcome === "unavailable" || event.outcome === "analytics_write" ? "error"
    : event.outcome === "missing_configuration" || (event.operation === "analytics.ingestion" &&
      (event.status === 400 || event.status === 413 || event.status === 429)) ? "warn" : "info";
  const environment = process.env.CONTEXT ?? process.env.NODE_ENV;
  const line = JSON.stringify({
    timestamp: new Date().toISOString(), level,
    environment: environment && ["production", "deploy-preview", "branch-deploy", "development", "test"].includes(environment)
      ? environment : "unknown",
    requestId, durationMs: Math.round(performance.now() - startedAt), ...event,
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}
