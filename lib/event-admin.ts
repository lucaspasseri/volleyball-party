import "server-only";
import { z } from "zod";
import { getGuest } from "./auth/server";
import { queryValue } from "./db";
import { eventSchema } from "./event";

const settings = z.object({ event: eventSchema, hasRsvps: z.boolean() });

export async function getEventSettings() {
  const guest = await getGuest();
  if (!guest) return null;
  const result = settings.nullable().parse(await queryValue("select pesca.event_settings($1) as value", [guest.id]));
  return result ? { actor: guest.id, ...result } : null;
}
