"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getEventSettings } from "@/lib/event-admin";
import { eventSchema, parseEventSettings } from "@/lib/event";
import { eventSettingsInput, type EventSettingsValues } from "@/lib/event-settings";
import { queryValue } from "@/lib/db";

const context = z.object({ id: z.uuid(), revision: z.number().int().positive() });
const resultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("saved"), event: eventSchema }),
  z.object({ status: z.enum(["forbidden", "conflict", "acknowledge"]) }),
]);

export async function saveEventSettings(
  expected: unknown,
  values: EventSettingsValues,
  acknowledged: boolean,
) {
  try {
    const current = await getEventSettings();
    if (!current) return { status: "forbidden" as const };
    const version = context.safeParse(expected);
    if (!version.success || version.data.id !== current.event.id || version.data.revision !== current.event.revision) {
      return { status: "conflict" as const };
    }
    const parsed = parseEventSettings(eventSettingsInput(values), current.event);
    if (!parsed.success) return { status: "invalid" as const, fields: z.flattenError(parsed.error).fieldErrors };
    const result = resultSchema.parse(await queryValue(
      "select pesca.update_event_settings($1, $2, $3, $4::jsonb, $5) as value",
      [current.actor, current.event.id, current.event.revision, parsed.data, acknowledged === true],
    ));
    if (result.status === "saved") {
      revalidatePath("/");
      revalidatePath("/admin/event");
    }
    return result;
  } catch {
    return { status: "unavailable" as const };
  }
}
