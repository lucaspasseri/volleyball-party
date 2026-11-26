import { getPublicAttendance } from "@/lib/rsvp-data";

const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  try {
    const attendance = await getPublicAttendance();
    if (attendance) return Response.json(attendance, { headers });
  } catch {
    // The response remains generic for a database or contract failure.
  }
  return Response.json({ error: "unavailable" }, { status: 503, headers });
}
