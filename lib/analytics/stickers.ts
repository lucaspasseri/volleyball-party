import { feet, type Placement } from "../beach";
import { isCharacter, type SceneStickerId } from "../characters";
import { stickerCollections } from "../stickers";
import { playgroundScene } from "./events";

export function stickerProperties(id: SceneStickerId) {
  if (isCharacter(id)) return { scene: playgroundScene, stickerId: "personalized", collectionId: "personalized" } as const;
  const collection = stickerCollections.find(({ ids }) => ids.includes(id))!;
  return { scene: playgroundScene, stickerId: id, collectionId: collection.id } as const;
}

export function stickerCoordinates(placement: Placement) {
  const { x, y } = feet(placement);
  const normalize = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 10_000) / 10_000;
  return { x: normalize(x), y: normalize(y) };
}
