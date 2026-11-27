"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { after } from "next/server";
import { ANALYTICS_PREFERENCE_COOKIE } from "@/lib/analytics/identity";
import { insertRsvpCompleted } from "@/lib/analytics/persistence";
import { createRsvpCompletedEvent } from "@/lib/analytics/rsvp";
import { getGuest } from "@/lib/auth/server";
import { queryValue } from "@/lib/db";
import { persistRsvp } from "@/lib/rsvp-mutation";
import type { MutationResult } from "@/lib/rsvp";

export async function saveRsvp(
  input: unknown,
  analyticsIdentity?: unknown,
): Promise<MutationResult> {
  const result = await persistRsvp(input, {
    user: getGuest,
    save: (actor, data, code) =>
      queryValue("select pesca.save_rsvp($1, $2::jsonb, $3) as value", [
        actor,
        data,
        code,
      ]),
  });
  if (result.ok) {
    if (result.rsvp && analyticsIdentity !== undefined) {
      try {
        const preference = (await cookies()).get(ANALYTICS_PREFERENCE_COOKIE)?.value;
        const event = createRsvpCompletedEvent(
          preference,
          analyticsIdentity,
          result.rsvp.id,
          new Date(),
          process.env.ANALYTICS_RSVP_SECRET,
        );
        if (event) {
          const attendanceConfirmed = result.rsvp.attendance_status === "going";
          after(async () => {
            try {
              await insertRsvpCompleted(event, attendanceConfirmed);
            } catch {
              console.warn("Não foi possível registrar a métrica de confirmação.");
            }
          });
        }
      } catch {
        console.warn("Não foi possível preparar a métrica de confirmação.");
      }
    }
    revalidatePath("/");
    revalidatePath("/organizador");
  }
  return result;
}
