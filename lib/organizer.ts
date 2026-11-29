import { z } from "zod";
import { savedRsvpSchema, attendanceOptions } from "./rsvp";
import { serializeCsv } from "./csv";
import { speechMessageSchema } from "./speech-message";

export const organizerRowSchema = savedRsvpSchema.extend({
  event_id: z.uuid().optional(),
  guest_profiles: z.object({ full_name: z.string() }),
  sticker_message: speechMessageSchema.optional(),
});
export type OrganizerRow = z.infer<typeof organizerRowSchema>;

export function attendanceCsv(rows: OrganizerRow[]) {
  return serializeCsv({
    columns: [
      "Nome",
      "Presença",
      "Contribuição",
      "Acompanhantes",
      "Mensagem",
      "Nome público",
      "Foto pública",
      "Ocultado",
      "Atualizado em",
    ],
    rows: rows.map((row) => [
      row.guest_profiles.full_name,
      attendanceOptions.find((o) => o.value === row.attendance_status)?.label ?? "",
      row.contribution ?? "",
      String(row.companions_count),
      row.message ?? "",
      row.public_visibility_consent ? "Sim" : "Não",
      row.avatar_visibility_consent ? "Sim" : "Não",
      row.hidden ? "Sim" : "Não",
      row.updated_at,
    ]),
  });
}
