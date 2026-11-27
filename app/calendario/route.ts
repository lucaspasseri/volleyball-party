import { calendarFile } from "@/lib/calendar";
import { getActiveEvent } from "@/lib/event-server";

export async function GET(request: Request) {
  const cache = { "Cache-Control": "no-store" };
  const event = await getActiveEvent().catch(() => null);
  if (!event) return new Response(null, { status: 503, headers: cache });
  const expected = new URL(request.url).searchParams.get("event");
  if (expected && expected !== event.id) {
    return new Response("O evento mudou. Abra novamente o convite.", { status: 409, headers: cache });
  }
  return new Response(calendarFile(event), {
    headers: {
      ...cache,
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="convite-volei.ics"',
    },
  });
}
