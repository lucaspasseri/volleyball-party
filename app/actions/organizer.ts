"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getGuest } from "@/lib/auth/server";
import { queryEventValue, StaleEventError } from "@/lib/db";
import { speechMessageSchema } from "@/lib/speech-message";

const moderationTarget = z.object({ eventId: z.uuid(), id: z.uuid() });
const moderationResult = z.object({ ok: z.boolean(), code: z.string().optional() });

export async function moderateRsvp(input: unknown) {
  const parsed = moderationTarget.extend({ hidden: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Resposta inválida." };
  try {
    const actor = await getGuest();
    if (!actor)
      return { ok: false, message: "Acesso restrito ao organizador." };
    const data = moderationResult.parse(await queryEventValue(
      parsed.data.eventId,
      "select pesca.moderate_rsvp($1, $2, $3) as value",
      [actor.id, parsed.data.id, parsed.data.hidden],
      true,
    ));
    if (data.code === "forbidden")
      return { ok: false, message: "Acesso restrito ao organizador." };
    if (!data.ok)
      return {
        ok: false,
        message:
          data?.code === "rate_limited"
            ? "Espere um minuto antes de tentar novamente."
            : "Não foi possível atualizar a resposta.",
      };
    revalidatePath("/");
    revalidatePath("/organizador");
    return {
      ok: true,
      message: parsed.data.hidden
        ? "Resposta ocultada da lista e das contagens."
        : "Resposta restaurada.",
    };
  } catch (error) {
    if (error instanceof StaleEventError) return { ok: false, message: error.message };
    return { ok: false, message: "Falha de conexão. Tente novamente." };
  }
}

export async function removeStickerMessage(input: unknown) {
  const parsed = moderationTarget.extend({ message: speechMessageSchema }).safeParse(input);
  if (!parsed.success || !parsed.data.message) return { ok: false, message: "Mensagem inválida." };
  try {
    const actor = await getGuest();
    if (!actor) return { ok: false, message: "Acesso restrito ao organizador." };
    const data = moderationResult.parse(await queryEventValue(
      parsed.data.eventId,
      "select pesca.remove_sticker_message($1, $2, $3) as value",
      [actor.id, parsed.data.id, parsed.data.message],
      true,
    ));
    if (data.code === "forbidden") return { ok: false, message: "Acesso restrito ao organizador." };
    if (data.code === "rate_limited") return { ok: false, message: "Espere um minuto antes de tentar novamente." };
    revalidatePath("/organizador");
    if (!data.ok) return { ok: false, message: "A mensagem mudou. Confira a lista atualizada." };
    revalidatePath("/");
    return { ok: true, message: "Mensagem da figurinha removida." };
  } catch (error) {
    if (error instanceof StaleEventError) return { ok: false, message: error.message };
    return { ok: false, message: "Falha de conexão. Tente novamente." };
  }
}
