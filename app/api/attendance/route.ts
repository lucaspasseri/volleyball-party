import { z } from "zod";
import { StaleEventError } from "@/lib/db";
import { getPublicAttendance } from "@/lib/rsvp-data";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const event = z.uuid().safeParse(request.headers.get("x-event-id"));
  if (!event.success) return Response.json({ error: "stale_event" }, { status: 409, headers });
  try {
    const attendance = await getPublicAttendance(event.data);
    if (attendance) return Response.json(attendance, { headers });
  } catch (error) {
    if (error instanceof StaleEventError) return Response.json({ error: "stale_event" }, { status: 409, headers });
    // The response remains generic for a database or contract failure.
  }
  return Response.json({ error: "unavailable" }, { status: 503, headers });
}
