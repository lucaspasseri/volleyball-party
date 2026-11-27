"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, MapPin, Sticker, UsersRound } from "lucide-react";
import { saveBeachSticker } from "@/app/actions/beach";
import { getAnalyticsPreference, trackEventFor } from "@/lib/analytics/client";
import { playgroundScene } from "@/lib/analytics/events";
import { stickerProperties } from "@/lib/analytics/stickers";
import {
  feet,
  placementAt,
  suggestSpot,
  zones,
  type Placement,
  type GroundPosition,
  type SceneRow,
  type ZoneId,
} from "@/lib/beach";
import {
  sceneSticker,
  type SceneStickerId,
  type Photo,
  type Character,
} from "@/lib/characters";
import { StickerArt } from "./sticker-art";
import { SceneViewport, type CameraTarget } from "./scene-viewport";

const Gallery = dynamic(() => import("./sticker-gallery"));
type Props = {
  eventId: string;
  rows: SceneRow[];
  photo: Photo | null;
  hasProfilePhoto: boolean;
  canEdit: boolean;
  shared: boolean;
  unavailable: boolean;
};
export function BeachExperience({
  eventId,
  rows,
  canEdit,
  shared,
  unavailable,
  photo,
  hasProfilePhoto,
}: Props) {
  const router = useRouter();
  const [confirmed, setConfirmed] = useState(false);
  const own = rows.find((r) => r.mine);
  const [album, setAlbum] = useState(false);
  const [draft, setDraft] = useState<Placement | null>(null);
  const [active, setActive] = useState<ZoneId | null>(null);
  const [focus, setFocus] = useState<CameraTarget | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [settled, setSettled] = useState(false);
  const count = rows.filter((r) => r.shared).length;
  const others = rows.filter((row) => !row.mine).map(feet);
  function pick(sticker_id: SceneStickerId, character?: Character) {
    trackEventFor(eventId, "sticker_selected", stickerProperties(sticker_id));
    const zone_id = active ?? own?.zone_id ?? sceneSticker(sticker_id).zone;
    const previous = draft ?? own;
    const point = previous
      ? { ...feet(previous), zone_id: previous.zone_id }
      : suggestSpot(zone_id, others, sticker_id);
    const next = placementAt(point, sticker_id);
    setDraft({ ...next, character });
    setConfirmed(false);
    setActive(next.zone_id);
    setFocus({ point: feet(next) });
    setAlbum(false);
    setMessage("");
    setSettled(false);
  }
  function chooseZone(zone_id: ZoneId) {
    const point = draft
      ? suggestSpot(zone_id, others, draft.sticker_id)
      : { ...zones[zone_id].anchors[0], zone_id };
    setActive(zone_id);
    setFocus({ point });
    if (draft && !pending) move(point);
  }
  function move(point: GroundPosition) {
    if (!draft || pending) return;
    setDraft({ ...draft, ...placementAt(point, draft.sticker_id) });
    setActive(point.zone_id);
    setMessage("");
  }
  async function save() {
    if (!draft || pending) return;
    const measure = getAnalyticsPreference() === "allow";
    setPending(true);
    try {
      const result = await saveBeachSticker(eventId, draft, confirmed);
      setMessage(result.message);
      if (result.ok) {
        const measurement = measure && result.measurement;
        if (measurement) {
          const { properties, placed, previous } = measurement;
          if (placed) trackEventFor(eventId, "sticker_placed", properties);
          if (previous && (previous.x !== properties.x || previous.y !== properties.y)) {
            trackEventFor(eventId, "sticker_repositioned", { ...properties, previousX: previous.x, previousY: previous.y });
          }
        }
        setDraft(null);
        setSettled(true);
      }
    } catch {
      setMessage(
        "A conexão caiu. Seu rascunho continua aqui para tentar de novo.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="beach-experience">
      <div className="beach-actions">
        <div className="beach-participants">
          <UsersRound size={19} />
          {unavailable
            ? "Lista indisponível"
            : count === 0
              ? "A praia espera a turma"
              : `${count} ${count === 1 ? "figurinha" : "figurinhas"} na praia`}
        </div>
        <button
          className="beach-album-button"
          disabled={pending}
          onClick={() => {
            trackEventFor(eventId, "sticker_picker_opened", { scene: playgroundScene });
            setAlbum(true);
          }}
        >
          <Sticker size={18} />
          {canEdit
            ? draft
              ? "Trocar figurinha"
              : own
                ? "Editar meu lugar"
                : "Escolher figurinha"
            : "Ver figurinhas"}
        </button>
      </div>
      {draft && canEdit && (
        <div className="beach-editor">
          <StickerArt id={draft.sticker_id} {...draft.character} size={58} />
          <div>
            <strong>{sceneSticker(draft.sticker_id).name}</strong>
            <p>Escolha uma área, toque no mapa ou arraste sua figurinha.</p>
            {draft.character && (
              <label className="character-consent">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                {shared
                  ? "Ao adicionar seu personagem ao cenário, sua foto ficará visível para os outros convidados."
                  : "Quero usar minha foto no cenário. Só eu vejo meu personagem enquanto minha presença for privada."}
              </label>
            )}
            <small>
              {shared
                ? "Seu primeiro nome e sua figurinha ficarão visíveis na praia."
                : "Só você vê sua figurinha. A visibilidade é definida na confirmação de presença."}
            </small>
          </div>
          <div className="editor-buttons">
            <button
              className="button button-small"
              disabled={pending || Boolean(draft.character && !confirmed)}
              onClick={save}
            >
              <Check size={17} />
              {pending ? "Guardando…" : "Guardar lugar"}
            </button>
            <button
              disabled={pending}
              onClick={() => {
                setDraft(null);
                setMessage("");
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
      {message && (
        <p className="beach-feedback" aria-live="polite">
          {message}
        </p>
      )}
      {unavailable && (
        <p className="beach-feedback">
          Não conseguimos carregar as figurinhas. Recarregue para tentar de
          novo.
        </p>
      )}
      <SceneViewport
        eventId={eventId}
        rows={rows}
        draft={canEdit ? draft : null}
        others={others}
        pending={pending}
        active={active}
        focus={focus}
        onZone={chooseZone}
        onMove={move}
        settled={settled}
      />
      {!canEdit && !unavailable && (
        <p className="beach-invite">
          <MapPin size={17} />
          <span>
            Quer aparecer por aqui?{" "}
            <a href="#presenca" data-analytics-link="presenca">Confirme sua presença.</a>
          </span>
        </p>
      )}
      {album && (
        <Gallery
          eventId={eventId}
          initial={draft?.sticker_id ?? own?.sticker_id ?? "levantadora"}
          canEdit={canEdit}
          initialCharacter={(draft ?? own)?.character}
          photo={photo}
          hasProfilePhoto={hasProfilePhoto}
          onPhotoChange={() => {
            if (draft?.character) setDraft(null);
            setMessage("");
            router.refresh();
          }}
          onPick={pick}
          onClose={() => setAlbum(false)}
        />
      )}
    </div>
  );
}
