"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { placementPositionSchema, placementSchema } from "@/lib/beach";
import { ANALYTICS_PREFERENCE_COOKIE, parsePreference } from "@/lib/analytics/identity";
import { analyticsPlacementId } from "@/lib/analytics/sticker-server";
import { stickerCoordinates, stickerProperties } from "@/lib/analytics/stickers";
import { getGuest } from "@/lib/auth/server";
import { queryEventValue, StaleEventError } from "@/lib/db";
import { z } from "zod";

const analyticsResult = z.object({
  placement: z.uuid(),
  previous: placementPositionSchema.nullable(),
});

async function placementMeasurement(response: unknown, placement: z.infer<typeof placementSchema>) {
  try {
    if (parsePreference((await cookies()).get(ANALYTICS_PREFERENCE_COOKIE)?.value) !== "allow") return;
    const metadata = analyticsResult.safeParse(response);
    if (!metadata.success) return;
    const { previous, placement: id } = metadata.data;
    return {
      properties: { ...stickerProperties(placement.sticker_id), placementId: analyticsPlacementId(id), ...stickerCoordinates(placement) },
      placed: previous?.sticker_id !== placement.sticker_id,
      previous: previous ? stickerCoordinates(previous) : null,
    };
  } catch {
    // Analytics metadata is optional for a successful save.
  }
}

export async function saveBeachSticker(eventId: string, input: unknown, consent = false) {
  if (!z.uuid().safeParse(eventId).success) return { ok: false, message: "Abra novamente o convite." };
  const parsed = placementSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      message: "Escolha uma figurinha e um ponto dentro da praia.",
    };
  try {
    const guest = await getGuest();
    if (!guest)
      return { ok: false, message: "Entre novamente para guardar seu lugar." };
    const p = parsed.data;
    if (p.character && consent !== true)
      return { ok: false, message: "Confirme o uso da sua foto no cenário." };
    const params = [guest.id, p.sticker_id, p.zone_id, p.x, p.y];
    const response = await queryEventValue(eventId,
      p.character
        ? "select pesca.write_beach_placement($1,$2,$3,$4,$5,$6,$7,$8) as value"
        : "select pesca.save_beach_sticker($1,$2,$3,$4,$5) as value",
      p.character ? [...params, p.character.photoId, p.character.face, consent] : params,
      true,
    );
    const data = z.object({ ok: z.boolean(), code: z.string().optional() }).parse(response);
    if (!data?.ok)
      return {
        ok: false,
        message:
          data?.code === "rate_limited"
            ? "Espere um minuto antes de salvar de novo."
            : "Confira sua confirmação de presença antes de salvar.",
      };
    revalidatePath("/");
    const measurement = await placementMeasurement(response, p);
    return { ok: true, message: "Lugar guardado!", measurement };
  } catch (error) {
    if (error instanceof StaleEventError) return { ok: false, message: error.message };
    return { ok: false, message: "Não deu para guardar agora. Tente de novo." };
  }
}
