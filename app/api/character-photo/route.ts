import sharp from "sharp";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { addStickerRemovalHeader } from "@/lib/analytics/sticker-server";
import { getGuest } from "@/lib/auth/server";
import { siteOrigin } from "@/lib/site-origin";
import { queryEventValue, StaleEventError } from "@/lib/db";
import {
  importProfilePhoto,
  PhotoInputError,
  readPhotoBody,
} from "@/lib/character-photo";

function failure(message: string, status: number) {
  return Response.json({ message }, { status });
}
export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== siteOrigin())
    return new Response(null, { status: 403 });
  try {
    const guest = await getGuest();
    if (!guest) return failure("Entre novamente para usar sua foto.", 401);
    const event = z.uuid().safeParse(request.headers.get("x-event-id"));
    if (!event.success) return failure("Abra novamente o convite.", 409);
    const previous = request.headers.get("x-previous-photo");
    if (previous && !z.uuid().safeParse(previous).success)
      return failure("Foto inválida.", 400);
    if (
      !(await queryEventValue(event.data, "select pesca.begin_character_photo($1) as value", [
        guest.id,
      ], true))
    )
      return failure(
        "Confira sua presença ou tente novamente em um minuto.",
        429,
      );
    const image =
      new URL(request.url).searchParams.get("source") === "google"
        ? await importProfilePhoto(guest.avatar)
        : await readPhotoBody(request);
    const { width, height } = await sharp(image).metadata();
    const aspect = width / height;
    const result = await queryEventValue(
      event.data,
      "select pesca.store_character_photo_with_placement($1,$2,$3,$4) as value",
      [guest.id, image, aspect, previous], true,
    );
    if (!result) return failure("Sua foto mudou. Recarregue a página e tente novamente.", 409);
    const { photoId } = z.object({ photoId: z.uuid() }).parse(result);
    const headers = new Headers({ "Cache-Control": "private, no-store" });
    addStickerRemovalHeader(headers, request, result);
    return Response.json({ photoId, aspect }, { headers });
  } catch (error) {
    if (error instanceof StaleEventError) return failure(error.message, 409);
    return error instanceof PhotoInputError
      ? failure(error.message, 400)
      : failure("Não deu para guardar a foto. Tente novamente.", 503);
  }
}
