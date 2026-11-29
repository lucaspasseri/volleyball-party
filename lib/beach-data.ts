import "server-only";
import { photoSchema, type Photo } from "./characters";
import { canPlaceSticker } from "./rsvp";
import { getRsvpView } from "@/lib/rsvp-data";
import { getGuest } from "@/lib/auth/server";
import { queryEventValue } from "@/lib/db";
import { sceneRowsSchema, type SceneRow } from "@/lib/beach";

export async function getBeachView(eventId: string) {
  const view = await getRsvpView(eventId);
  let rows: SceneRow[] = [];
  let photo: Photo | null = null;
  let unavailable = false;
  if (view.configured) {
    try {
      const guest = await getGuest();
      const [scene, asset] = await Promise.all([
        queryEventValue(eventId, "select pesca.character_beach_scene_with_messages($1) as value", [
          guest?.id ?? null,
        ]),
        guest
          ? queryEventValue(eventId, "select pesca.own_character_photo($1) as value", [
              guest.id,
            ])
          : null,
      ]);
      rows = sceneRowsSchema.parse(scene);
      photo = photoSchema.nullable().parse(asset);
    } catch {
      unavailable = true;
    }
  }
  return {
    rows,
    photo,
    hasProfilePhoto: Boolean(view.user?.avatarUrl),
    unavailable,
    canEdit: canPlaceSticker(Boolean(view.user), view.rsvp) && !unavailable,
    shared: view.rsvp?.public_visibility_consent ?? false,
    identity: view.rsvp?.id ?? "visitor",
  };
}
