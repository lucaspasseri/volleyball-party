import { z } from "zod";
import type { NextRequest } from "next/server";
import { addStickerRemovalHeader } from "@/lib/analytics/sticker-server";
import { getGuest } from "@/lib/auth/server";
import { siteOrigin } from "@/lib/site-origin";
import { queryEventValue, queryValue, StaleEventError } from "@/lib/db";

type Context = { params: Promise<{ id: string }> };
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success)
    return new Response(null, { status: 404, headers });
  const read = (owner: string | null) =>
    queryValue("select pesca.read_character_photo($1,$2) as value", [
      owner,
      id,
    ]);
  // Shared portraits can be served without one hosted auth check per guest on the map.
  let bytes = await read(null);
  if (!bytes) {
    const guest = await getGuest();
    if (guest) bytes = await read(guest.id);
  }
  return Buffer.isBuffer(bytes)
    ? new Response(new Uint8Array(bytes), {
        headers: { ...headers, "Content-Type": "image/webp" },
      })
    : new Response(null, { status: 404, headers });
}
export async function DELETE(request: NextRequest, context: Context) {
  if (request.headers.get("origin") !== siteOrigin())
    return new Response(null, { status: 403 });
  const guest = await getGuest();
  if (!guest) return new Response(null, { status: 401 });
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success)
    return new Response(null, { status: 404 });
  const event = z.uuid().safeParse(request.headers.get("x-event-id"));
  if (!event.success) return Response.json({ message: "Abra novamente o convite." }, { status: 409, headers });
  const removed = await queryEventValue(event.data,
    "select pesca.remove_character_photo_with_placement($1,$2) as value",
    [guest.id, id], true,
  ).catch(error => {
    if (error instanceof StaleEventError) return error;
    throw error;
  });
  if (removed instanceof StaleEventError) return Response.json({ message: removed.message }, { status: 409, headers });
  if (!removed) return new Response(null, { status: 404, headers });
  const responseHeaders = new Headers(headers);
  addStickerRemovalHeader(responseHeaders, request, removed);
  return new Response(null, { status: 204, headers: responseHeaders });
}
