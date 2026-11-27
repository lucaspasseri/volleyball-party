import "server-only";
import { queryAnalyticsValue } from "@/lib/db";
import { analyticsError, analyticsLog, analyticsRequestId, type AnalyticsReportOperation } from "./operations";

export async function observeReport<T extends { status: string }>(
  report: AnalyticsReportOperation,
  operation: (query: typeof queryAnalyticsValue) => Promise<T>,
) {
  const startedAt = performance.now();
  const requestId = analyticsRequestId();
  let queryMs: number | undefined;
  const query: typeof queryAnalyticsValue = async (statement, params) => {
    const queryStart = performance.now();
    try {
      return await queryAnalyticsValue(statement, params);
    } finally {
      queryMs = Math.round(performance.now() - queryStart);
    }
  };
  try {
    const result = await operation(query);
    if (result.status !== "signed-out") {
      analyticsLog({ operation: "analytics.report", report, queryMs,
        outcome: result.status === "forbidden" ? "forbidden" : "ok" }, requestId, startedAt);
    }
    return result;
  } catch (error) {
    analyticsLog({ operation: "analytics.report", report, queryMs, outcome: "unavailable",
      error: analyticsError(error) }, requestId, startedAt);
    throw error;
  }
}
