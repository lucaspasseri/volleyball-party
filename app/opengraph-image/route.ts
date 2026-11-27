import { getActiveEvent } from "@/lib/event-server";
import { invitationImage } from "./image";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const event = await getActiveEvent().catch(() => null);
  if (!event) return new Response(null, { status: 503, headers });
  const expected = new URL(request.url).searchParams.get("event");
  if (expected && expected !== event.id) return new Response(null, { status: 404, headers });
  return invitationImage(event);
}
