import { getActiveEvent } from "@/lib/event-server";
import { getWeather } from "@/lib/weather";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const event = await getActiveEvent().catch(() => null);
  if (!event) return Response.json({ weather: null }, { status: 503, headers });
  const expected = request.headers.get("x-event-revision");
  if (expected !== `${event.id}:${event.revision}`) {
    return Response.json({ weather: null }, { status: 409, headers });
  }
  const weather = await getWeather(event);
  return Response.json({ weather }, { status: weather ? 200 : 503, headers });
}
