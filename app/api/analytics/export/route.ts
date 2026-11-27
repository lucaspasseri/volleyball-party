import { type NextRequest } from "next/server";
import { readStudioParams } from "@/lib/analytics/studio/contract";
import { serializeCsv } from "@/lib/analytics/studio/serialization";
import { exportForOrganizer } from "@/lib/analytics/studio/server";

export const dynamic = "force-dynamic";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(request: NextRequest) {
  const fail = (status: number, error: string) => Response.json({ error }, { status, headers: privateHeaders });
  try {
    const result = await exportForOrganizer(() => {
      const params = request.nextUrl.searchParams;
      if (params.size !== new Set(params.keys()).size) return null;
      return readStudioParams(Object.fromEntries(params));
    });
    if (result.status === "signed-out") return fail(401, "unauthorized");
    if (result.status === "forbidden") return fail(403, "forbidden");
    if (result.status === "invalid") return fail(400, "invalid_parameters");
    if (result.status === "pending") return fail(409, "publication_pending");
    if (result.status === "too-large") return fail(422, "report_too_large");
    const { artifact } = result;
    const { target, from, to, event } = artifact.metadata;
    const csv = request.nextUrl.searchParams.get("formato") === "csv";
    const extension = csv ? "csv" : "json";
    const body = csv ? serializeCsv(artifact.tables[0]) : JSON.stringify(artifact);
    if (Buffer.byteLength(body, "utf8") > 1_000_000) return fail(422, "result_too_large");
    return new Response(body, {
      headers: {
        ...privateHeaders,
        "Content-Type": csv ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${target}-${event.id}-${from}-${to}.${extension}"`,
        "X-Analytics-Metadata": Buffer.from(JSON.stringify(artifact.metadata)).toString("base64url"),
      },
    });
  } catch {
    return fail(503, "unavailable");
  }
}
