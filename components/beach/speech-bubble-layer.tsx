"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import { AnimatePresence, type MotionValue } from "motion/react";
import type { Point } from "@/lib/beach";
import type { SceneStickerId } from "@/lib/characters";
import { SpeechBubble } from "./speech-bubble";
import { stickerSilhouette } from "./scene-sticker";

export type Bubble = {
  id: string;
  sticker: SceneStickerId;
  message: string;
  ground: Point;
};

type Box = { left: number; top: number; width: number; height: number };
type Side = "above" | "below" | "left" | "right";
const mapInset = 7;
const tailGap = 9;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

function overlap(box: Box, placed: Box, gap = 5) {
  const width = Math.min(box.left + box.width, placed.left + placed.width) - Math.max(box.left, placed.left);
  const height = Math.min(box.top + box.height, placed.top + placed.height) - Math.max(box.top, placed.top);
  return Math.max(0, width + gap) * Math.max(0, height + gap);
}

function placeBubble(
  anchor: { x: number; top: number; bottom: number },
  width: number,
  height: number,
  view: { width: number; height: number },
  occupied: Box[],
) {
  const vertical = (side: Side, top: number) => [0, -0.32, 0.32].map((shift) => ({
    side, top, left: anchor.x - width / 2 + width * shift,
  }));
  const positions = [
    ...vertical("above", anchor.top - height - tailGap),
    ...vertical("below", anchor.bottom + tailGap),
    { side: "right" as const, left: anchor.x + tailGap, top: anchor.top - height / 2 },
    { side: "left" as const, left: anchor.x - width - tailGap, top: anchor.top - height / 2 },
  ];
  let best: { box: Box; side: Side; collision: number; score: number } | undefined;
  for (const position of positions) {
    const box = {
      left: clamp(position.left, mapInset, view.width - width - mapInset),
      top: clamp(position.top, mapInset, view.height - height - mapInset),
      width,
      height,
    };
    // Clamping along the tail's axis can place the bubble over the sticker.
    const separated = position.side === "above" || position.side === "below";
    const shift = separated ? box.top - position.top : box.left - position.left;
    const collision = occupied.reduce((sum, other) => sum + overlap(box, other), 0);
    const score = collision + 8 * Math.abs(shift);
    const candidate = { box, side: position.side, collision, score };
    if (!score) return candidate;
    if (!best || score < best.score) best = candidate;
  }
  return best!;
}

export function SpeechBubbleLayer({ bubbles, viewport, stage, draftX, draftY }: {
  bubbles: Bubble[];
  viewport: RefObject<HTMLDivElement | null>;
  stage: RefObject<HTMLDivElement | null>;
  draftX: MotionValue<number>;
  draftY: MotionValue<number>;
}) {
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const camera = viewport.current;
    const art = stage.current;
    if (!bubbles.length || !layer.current || !camera || !art) return;
    const notes = new Map(
      Array.from(layer.current.querySelectorAll<HTMLElement>("[data-speech-anchor]"))
        .map((note) => [note.dataset.speechAnchor, note]),
    );
    let frame = 0;
    const layout = () => {
      frame = 0;
      const view = { width: camera.clientWidth, height: camera.clientHeight };
      const width = art.offsetWidth;
      const height = art.offsetHeight;
      const left = camera.scrollLeft;
      const top = camera.scrollTop;
      const cards = bubbles.flatMap((bubble) => {
        const note = notes.get(bubble.id);
        if (!note) return [];
        const ground = bubble.id === "draft" ? { x: draftX.get(), y: draftY.get() } : bubble.ground;
        const silhouette = stickerSilhouette(ground, bubble.sticker);
        const anchor = {
          x: silhouette.x * width - left,
          top: silhouette.top * height - top,
          bottom: silhouette.bottom * height - top,
        };
        const visible = anchor.x >= 0 && anchor.x <= view.width && anchor.bottom >= 0 && anchor.top <= view.height;
        note.style.visibility = visible ? "visible" : "hidden";
        return visible ? [{
          anchor, note, width: note.offsetWidth, height: note.offsetHeight, draft: bubble.id === "draft",
        }] : [];
      });
      const draftFirst = (a: typeof cards[number], b: typeof cards[number]) => Number(b.draft) - Number(a.draft);
      const arrange = (ordered: typeof cards) => {
        const occupied: Box[] = [];
        let collisions = 0;
        const placed = ordered.map(({ anchor, note, width, height }) => {
          const position = placeBubble(anchor, width, height, view, occupied);
          occupied.push(position.box);
          collisions += position.collision;
          return { anchor, note, ...position };
        });
        return { placed, collisions };
      };
      let arrangement = arrange(cards.sort((a, b) => draftFirst(a, b) || a.anchor.top - b.anchor.top));
      if (arrangement.collisions) {
        // Give the largest overlapping notes first choice of space on the second pass.
        const overlapping = new Set<HTMLElement>();
        for (const [index, current] of arrangement.placed.entries()) {
          for (const next of arrangement.placed.slice(index + 1)) {
            if (overlap(current.box, next.box, 0)) {
              overlapping.add(current.note);
              overlapping.add(next.note);
            }
          }
        }
        if (overlapping.size) {
          const priority = (card: typeof cards[number]) => overlapping.has(card.note) ? card.height * card.width : 0;
          const longestFirst = arrange(cards.sort((a, b) => draftFirst(a, b) || priority(b) - priority(a)));
          if (longestFirst.collisions < arrangement.collisions) arrangement = longestFirst;
        }
      }
      for (const [index, { anchor, note, box, side }] of arrangement.placed.entries()) {
        note.style.left = `${box.left}px`;
        note.style.top = `${box.top}px`;
        note.style.zIndex = String(bubbles.length - index);
        const isVertical = side === "above" || side === "below";
        const tail = isVertical
          ? clamp(anchor.x - box.left, 9, box.width - 9)
          : clamp(anchor.top - box.top, 9, box.height - 9);
        note.style.setProperty("--speech-tail", `${tail}px`);
        note.dataset.side = side;
      }
    };
    function schedule() {
      if (!frame) frame = requestAnimationFrame(layout);
    }
    layout();
    const observer = new ResizeObserver(schedule);
    observer.observe(camera);
    observer.observe(art);
    for (const note of notes.values()) observer.observe(note);
    camera.addEventListener("scroll", schedule, { passive: true });
    const stopX = draftX.on("change", schedule);
    const stopY = draftY.on("change", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      camera.removeEventListener("scroll", schedule);
      stopX();
      stopY();
    };
  }, [bubbles, stage, viewport, draftX, draftY]);
  return (
    <div className="speech-bubble-layer" ref={layer} aria-hidden="true">
      <AnimatePresence>
        {bubbles.map(({ id, message }) => <SpeechBubble key={id} anchor={id} message={message} />)}
      </AnimatePresence>
    </div>
  );
}
