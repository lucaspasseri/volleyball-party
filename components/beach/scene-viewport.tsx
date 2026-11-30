"use client";

import { beachScene } from "@/lib/beach-art";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { motion, useMotionValue, useReducedMotion } from "motion/react";
import {
  Armchair,
  Sofa,
  Crosshair,
  Footprints,
  Map,
  Minus,
  Plus,
  RotateCcw,
  Snowflake,
  Tent,
  Volleyball,
  Waves,
  Shell,
  X,
} from "lucide-react";
import {
  destination,
  feet,
  scenePoint,
  zoneIds,
  zones,
  type GroundPosition,
  type Placement,
  type Point,
  type SceneRow,
  type ZoneId,
} from "@/lib/beach";
import { artPoint, beachArt, beachAspect } from "@/lib/beach-art";
import { sceneSticker } from "@/lib/characters";
import { StickerArt } from "./sticker-art";
import foreground from "@/lib/beach-foreground.json";
import { trackEventFor } from "@/lib/analytics/client";
import { playgroundScene } from "@/lib/analytics/events";
import { useExposure } from "@/lib/analytics/exposure";
import {
  depthOrder,
  stickerProfile,
  stickerWidth,
} from "@/lib/beach-perspective";
import { DraftSticker, stickerStyle } from "./scene-sticker";
import { SpeechBubbleLayer, type Bubble } from "./speech-bubble-layer";

const icons = {
  quadras: Volleyball,
  gazebo: Tent,
  coolers: Snowflake,
  cadeiras: Armchair,
  torcida: Sofa,
  "beira-mar": Shell,
  mar: Waves,
  calcadao: Footprints,
};
const bubbleModes = {
  interactive: "Interativo",
  all: "Todas",
  hidden: "Oculto",
} as const;
type BubbleMode = keyof typeof bubbleModes;
export type CameraTarget = { point: Point };
type Props = {
  eventId: string;
  rows: SceneRow[];
  draft: Placement | null;
  draftMessage: string | null;
  active: ZoneId | null;
  focus: CameraTarget | null;
  onZone: (id: ZoneId) => void;
  others: Point[];
  pending: boolean;
  onMove: (p: GroundPosition) => void;
  settled: boolean;
};
export function SceneViewport({
  eventId,
  rows,
  draft,
  draftMessage,
  active,
  focus,
  onZone,
  onMove,
  others,
  pending,
  settled,
}: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const trackPlaygroundView = useCallback(() => trackEventFor(eventId, "playground_viewed", { scene: playgroundScene }), [eventId]);
  useExposure(viewport, trackPlaygroundView);
  const [zoom, setZoom] = useState(1);
  const [guestId, setGuestId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [bubbleMode, setBubbleMode] = useState<BubbleMode>("interactive");
  const speechGroup = useId();
  const draftX = useMotionValue(0);
  const draftY = useMotionValue(0);
  const [artState, setArtState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const attachArt = useCallback((image: HTMLImageElement | null) => {
    // A cached picture can finish loading before React hydrates the map.
    if (image?.complete && image.currentSrc) {
      setArtState(image.naturalWidth ? "ready" : "error");
    }
  }, []);
  const reduced = useReducedMotion();
  const center = useCallback((p: Point, smooth = false) => {
    const el = viewport.current!,
      art = stage.current!;
    el.scrollTo({
      left: p.x * art.offsetWidth - el.clientWidth / 2,
      top: p.y * art.offsetHeight - el.clientHeight / 2,
      behavior: smooth && !reduced ? "smooth" : "instant",
    });
  }, [reduced]);
  const zoomCenter = useRef<Point | null>(null);
  useLayoutEffect(() => {
    if (zoomCenter.current) {
      center(zoomCenter.current);
      zoomCenter.current = null;
    }
  }, [zoom, center]); // The camera targets the same artwork point after changing its physical size.
  const focusCamera = useEffectEvent((focus: CameraTarget) => {
    if (viewport.current!.clientWidth < 600 && zoom === 1) {
      zoomCenter.current = focus.point;
      setZoom(2);
    } else {
      center(focus.point, true);
    }
  });
  useEffect(() => {
    if (focus) focusCamera(focus);
  }, [focus]);
  const changeZoom = (next: number) => {
    const el = viewport.current!,
      art = stage.current!;
    zoomCenter.current = {
      x: (el.scrollLeft + el.clientWidth / 2) / art.offsetWidth,
      y: (el.scrollTop + el.clientHeight / 2) / art.offsetHeight,
    };
    setZoom(next);
  };
  const selectZone = (id: ZoneId) => {
    setGuestId(null);
    onZone(id);
  };
  const mine = draft ?? rows.find((r) => r.mine);
  const visibleRows = rows.filter((row) => !(draft && row.mine));
  const guest = visibleRows.find((row) => row.id === guestId);
  const bubbles: Bubble[] = [];
  if (bubbleMode !== "hidden") {
    if (draft && draftMessage) {
      bubbles.push({ id: "draft", sticker: draft.sticker_id, message: draftMessage, ground: feet(draft) });
    }
    const interaction = [hoveredId, focusedId, guest?.id].find(
      (id) => id && visibleRows.some((row) => row.id === id),
    );
    for (const row of visibleRows) {
      if (row.speech_message && (bubbleMode === "all" || row.id === interaction)) {
        bubbles.push({ id: row.id, sticker: row.sticker_id, message: row.speech_message, ground: feet(row) });
      }
    }
  }
  const down = useRef<Point | null>(null);
  return (
    <div className="beach-map">
      <div className="beach-map-bar">
        <div className="map-name">
          <Map size={20} />
          <strong>Praia de Copacabana</strong>
        </div>
        <div className="map-tools">
          {mine && (
            <button
              className="beach-icon"
              title="Centralizar minha figurinha"
              aria-label="Centralizar minha figurinha"
              onClick={() => center(feet(mine), true)}
            >
              <Crosshair />
            </button>
          )}
          <button
            className="beach-icon"
            aria-label="Diminuir zoom"
            disabled={zoom === 1}
            onClick={() => changeZoom(zoom - 0.5)}
          >
            <Minus />
          </button>
          <span className="zoom-label">{zoom * 100}%</span>
          <button
            className="beach-icon"
            aria-label="Aumentar zoom"
            disabled={zoom === 2}
            onClick={() => changeZoom(zoom + 0.5)}
          >
            <Plus />
          </button>
          <button
            className="beach-icon"
            aria-label="Restaurar vista inicial"
            title="Restaurar vista inicial"
            onClick={() => {
              zoomCenter.current = { x: 0, y: 0 };
              setZoom(1);
              center({ x: 0, y: 0 });
            }}
          >
            <RotateCcw />
          </button>
        </div>
      </div>
      <div className="speech-modes" role="group" aria-labelledby={speechGroup}>
        <span id={speechGroup}>Balões de fala</span>
        {(Object.keys(bubbleModes) as BubbleMode[]).map((mode) => (
          <label key={mode}>
            <input
              type="radio"
              name={speechGroup}
              checked={bubbleMode === mode}
              onChange={() => setBubbleMode(mode)}
            />
            <span>{bubbleModes[mode]}</span>
          </label>
        ))}
      </div>
      <div className="beach-map-frame">
        <div
          className="beach-camera"
          ref={viewport}
          aria-label="Mapa ilustrado da festa"
          tabIndex={0}
        >
          <div
            ref={stage}
            className={`beach-stage${draft ? " is-placing" : ""}`}
            style={{ width: zoom * 100 + "%" }}
            onPointerDown={(e) => {
              down.current = { x: e.clientX, y: e.clientY };
            }}
            onClick={(e) => {
              if ((e.target as Element).closest("button") || !down.current)
                return;
              if (
                Math.hypot(
                  e.clientX - down.current.x,
                  e.clientY - down.current.y,
                ) > 6
              )
                return;
              setGuestId(null);
              if (draft)
                onMove(
                  destination(
                    scenePoint(
                      { x: e.clientX, y: e.clientY },
                      e.currentTarget.getBoundingClientRect(),
                    ),
                    others,
                    true,
                    draft.sticker_id,
                  ),
                );
            }}
          >
            <picture>
              {zoom === 1 && (
                <source
                  media="(max-width: 700px)"
                  srcSet={beachScene.smallImage}
                />
              )}
              <img
                ref={attachArt}
                className="beach-art"
                src={beachScene.image}
                srcSet={`${beachScene.smallImage} 1000w, ${beachScene.image} ${beachScene.width}w`}
                sizes={
                  zoom > 1
                    ? "200vw"
                    : "(max-width: 700px) 700px, (max-width: 1300px) 92vw, 1200px"
                }
                loading="lazy"
                decoding="async"
                draggable={false}
                onLoad={() => setArtState("ready")}
                onError={() => setArtState("error")}
                alt="Na praia de Copacabana, famílias passeiam à beira-mar. Amigos conversam entre as duas quadras e o gazebo branco com coolers. Há cadeiras de praia à direita, bancos à esquerda e pedestres no calçadão."
              />
            </picture>
            {artState === "error" && (
              <div className="beach-image-error">
                A ilustração não carregou. Explore pelos nomes das áreas abaixo.
              </div>
            )}
            {artState === "ready" &&
              (rows.length > 0 || draft) &&
              foreground.regions.map(({ id, x, y, w, h, top, contact }) => (
                <span
                  key={id}
                  aria-hidden="true"
                  className="beach-foreground"
                  style={{
                    left: (x / beachArt.width) * 100 + "%",
                    top: (y / beachArt.height) * 100 + "%",
                    width: (w / beachArt.width) * 100 + "%",
                    height: (h / beachArt.height) * 100 + "%",
                    backgroundSize: `${(foreground.width / w) * 100}% ${(foreground.height / h) * 100}%`,
                    backgroundPosition: `0 ${(top / (foreground.height - h)) * 100}%`,
                    zIndex: depthOrder(artPoint(contact[0], contact[1])),
                  }}
                />
              ))}
            {visibleRows.map((row) => (
              <div
                key={row.id}
                className="beach-sticker-anchor"
                style={stickerStyle(feet(row), row.sticker_id)}
              >
                <motion.button
                  className="placed-sticker"
                  aria-label={`Figurinha de ${row.name}`}
                  aria-expanded={guestId === row.id}
                  aria-describedby={row.speech_message && bubbleMode !== "hidden" ? `speech-${row.id}` : undefined}
                  initial={
                    row.mine && settled && !reduced
                      ? { scale: 0.65, rotate: -10 }
                      : false
                  }
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", damping: 10 }}
                  whileHover={reduced ? undefined : { scale: 1.04 }}
                  onPointerEnter={(event) => {
                    if (event.pointerType === "mouse" || event.pointerType === "pen") setHoveredId(row.id);
                  }}
                  onPointerLeave={() => setHoveredId((id) => id === row.id ? null : id)}
                  onFocus={(event) => {
                    if (event.currentTarget.matches(":focus-visible")) {
                      setFocusedId(row.id);
                      setHoveredId(null);
                    }
                  }}
                  onBlur={() => setFocusedId((id) => id === row.id ? null : id)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setGuestId(null);
                      setHoveredId(null);
                      setFocusedId(null);
                    }
                  }}
                  onClick={() => {
                    setGuestId(guestId === row.id ? null : row.id);
                    center(feet(row), true);
                  }}
                >
                  <StickerArt id={row.sticker_id} {...row.character} />
                </motion.button>
                {row.speech_message && bubbleMode !== "hidden" && (
                  <span className="sr-only" id={`speech-${row.id}`}>{row.speech_message}</span>
                )}
              </div>
            ))}
            {guest && !bubbles.some((bubble) => bubble.id === guest.id) && (
              <span
                className="guest-tag"
                style={{
                  left: guest.x * 100 + "%",
                  top:
                    (feet(guest).y -
                      beachAspect *
                        stickerWidth(feet(guest), guest.sticker_id) *
                        stickerProfile(guest.sticker_id).anchor.y) *
                      100 +
                    "%",
                }}
              >
                {guest.name} · {zones[guest.zone_id].name}
              </span>
            )}
            {draft && (
              <DraftSticker
                draft={draft}
                x={draftX}
                y={draftY}
                stage={stage}
                onMove={onMove}
                others={others}
                pending={pending}
              />
            )}
          </div>
        </div>
        <SpeechBubbleLayer bubbles={bubbles} viewport={viewport} stage={stage} draftX={draftX} draftY={draftY} />
      </div>
      <div className="beach-legend" aria-label="Áreas da praia">
        {zoneIds.map((id) => {
          const Icon = icons[id];
          return (
            <button
              key={id}
              disabled={pending}
              aria-pressed={active === id}
              onClick={() => selectZone(id)}
            >
              <Icon size={17} />
              {zones[id].name}
            </button>
          );
        })}
      </div>
      <div className="beach-discovery" aria-live="polite">
        {guest ? (
          <>
            <StickerArt id={guest.sticker_id} {...guest.character} size={46} />
            <div>
              <strong>
                {guest.name}
                {guest.mine && " · você"}
              </strong>
              <p>
                {sceneSticker(guest.sticker_id).name} ·{" "}
                {zones[guest.zone_id].name}
              </p>
            </div>
            <button
              className="beach-icon"
              onClick={() => setGuestId(null)}
              aria-label="Fechar detalhes"
            >
              <X />
            </button>
          </>
        ) : (
          <>
            <Footprints size={22} />
            <div>
              {active ? (
                <>
                  <strong>{zones[active].name}</strong>
                  <p>{zones[active].line}</p>
                </>
              ) : (
                <p>
                  <span className="beach-pan-hint">
                    Amplie para ver de perto.{" "}
                  </span>
                  Escolha uma área para explorar a praia.
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
