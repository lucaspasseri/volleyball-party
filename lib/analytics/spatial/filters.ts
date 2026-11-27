import { z } from "zod";
import { beachScene } from "@/lib/beach-art";
import { stickerCollections, stickers, stickerIds } from "@/lib/stickers";
import { recentDates, reportDate, type ReportSearchParams } from "../reporting/filters";

export const spatialPath = "/admin/analytics/spatial";
export const spatialScenes = {
  [beachScene.id]: { ...beachScene, label: "Copacabana · v1" },
} as const;
export const spatialEvent = z.enum(["sticker_selected", "sticker_placed", "sticker_repositioned", "sticker_removed"]);
export const spatialEventLabels = {
  sticker_selected: "Seleções",
  sticker_placed: "Colocações",
  sticker_repositioned: "Reposicionamentos",
  sticker_removed: "Remoções",
} satisfies Record<z.infer<typeof spatialEvent>, string>;

export const spatialZone = z.enum([
  "coolers", "gazebo", "quadras", "torcida", "cadeiras", "calcadao", "mar", "orla", "areia", "outras",
]);
export const spatialSticker = z.enum([...stickerIds, "personalized"]);
export const spatialCollection = z.enum([...stickerCollections.map(({ id }) => id), "personalized"]);
const scene = z.enum(Object.keys(spatialScenes) as (keyof typeof spatialScenes)[]);
const formFields = z.object({
  from: reportDate,
  to: reportDate,
  scene,
  event: spatialEvent.nullable(),
  collection: spatialCollection.nullable(),
  sticker: spatialSticker.nullable(),
  zone: spatialZone.nullable(),
});

export type SpatialFilters = z.infer<typeof formFields>;

export function stickerLabel(id: z.infer<typeof spatialSticker>) {
  return id === "personalized" ? "Personagem personalizado" : stickers[id].name;
}

export function collectionLabel(id: z.infer<typeof spatialCollection>) {
  return id === "personalized" ? "Personalizadas" : stickerCollections.find((item) => item.id === id)?.name ?? id;
}

export function readSpatialFilters(params: ReportSearchParams, now = new Date()) {
  const defaults = recentDates(7, now);
  const input = {
    from: params.de ?? defaults.from,
    to: params.ate ?? defaults.to,
    scene: params.cena ?? beachScene.id,
    event: params.interacao === "" ? null : (params.interacao ?? null),
    collection: params.colecao === "" ? null : (params.colecao ?? null),
    sticker: params.figurinha === "" ? null : (params.figurinha ?? null),
    zone: params.zona === "" ? null : (params.zona ?? null),
  };
  const parsed = formFields.safeParse(input);
  const fields: SpatialFilters = {
    from: reportDate.safeParse(input.from).data ?? defaults.from,
    to: reportDate.safeParse(input.to).data ?? defaults.to,
    scene: scene.safeParse(input.scene).data ?? beachScene.id,
    event: spatialEvent.safeParse(input.event).data ?? null,
    collection: spatialCollection.safeParse(input.collection).data ?? null,
    sticker: spatialSticker.safeParse(input.sticker).data ?? null,
    zone: spatialZone.safeParse(input.zone).data ?? null,
  };
  if (!parsed.success) return { fields, filters: null, error: "Confira as datas e as opções do filtro." };

  const { from, to, collection, sticker } = parsed.data;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days < 1) return { fields, filters: null, error: "A data final precisa ser igual ou posterior à inicial." };
  if (days > 366) return { fields, filters: null, error: "Escolha um período de até 366 dias." };
  if (collection && sticker && (sticker === "personalized"
    ? collection !== "personalized"
    : !stickerCollections.some(({ id, ids }) => id === collection && ids.includes(sticker)))) {
    return { fields, filters: null, error: "Escolha uma figurinha da coleção selecionada." };
  }
  return { fields, filters: parsed.data, error: null };
}

export function spatialHref(filters: SpatialFilters) {
  const params = new URLSearchParams({ de: filters.from, ate: filters.to, cena: filters.scene });
  if (filters.event) params.set("interacao", filters.event);
  if (filters.collection) params.set("colecao", filters.collection);
  if (filters.sticker) params.set("figurinha", filters.sticker);
  if (filters.zone) params.set("zona", filters.zone);
  return `${spatialPath}?${params}`;
}
