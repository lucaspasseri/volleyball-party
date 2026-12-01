import { useEffect, useId, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, LayoutGrid } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { characterIds } from "@/lib/characters";
import { stickerCollections } from "@/lib/stickers";

const choices = [
  { id: "all", name: "Todos" },
  { id: "personal", name: "Meu personagem", count: characterIds.length },
  ...stickerCollections.map(({ id, name, ids }) => ({ id, name, count: ids.length })),
] as const;

type CollectionChoice = (typeof choices)[number]["id"];

function revealChip(rail: HTMLElement, chip: HTMLElement) {
  const strip = rail.getBoundingClientRect();
  const button = chip.getBoundingClientRect();
  if (button.left < strip.left + 4) {
    rail.scrollBy({ left: button.left - strip.left - 4, behavior: "instant" });
  } else if (button.right > strip.right - 4) {
    rail.scrollBy({ left: button.right - strip.right + 4, behavior: "instant" });
  }
}

export function StickerCollections({ active, onSelect }: {
  active: CollectionChoice;
  onSelect: (id: CollectionChoice) => void;
}) {
  const listId = useId();
  const reduced = useReducedMotion();
  const navigation = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const [edges, setEdges] = useState({ left: false, right: false });

  function updateEdges(element: HTMLDivElement) {
    const left = element.scrollLeft > 1;
    const right = element.scrollWidth - element.clientWidth - element.scrollLeft > 1;
    setEdges((previous) => previous.left === left && previous.right === right ? previous : { left, right });
  }

  useEffect(() => {
    if (expanded) return;
    const container = navigation.current!;
    const scroller = rail.current!;
    const chips = track.current!;
    const observer = new ResizeObserver(() => {
      setOverflow(chips.offsetWidth > container.clientWidth);
      updateEdges(scroller);
    });
    observer.observe(container);
    observer.observe(chips);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [expanded]);

  useEffect(() => {
    if (!expanded && rail.current && selected.current) revealChip(rail.current, selected.current);
  }, [active, expanded, overflow]);

  function scroll(direction: -1 | 1) {
    const element = rail.current!;
    element.scrollBy({ left: direction * Math.round(element.clientWidth * 0.75), behavior: reduced ? "instant" : "smooth" });
  }

  return (
    <div ref={navigation} className="album-navigation" data-overflow={overflow} data-expanded={expanded}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !expanded) return;
        event.preventDefault();
        setExpanded(false);
        toggle.current?.focus();
      }}>
      {overflow && (
        <button ref={toggle} type="button" className="album-collections-toggle"
          aria-label={expanded ? "Recolher coleções" : "Ver todas as coleções"}
          aria-controls={listId} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <LayoutGrid size={16} aria-hidden="true" /> {expanded ? "Recolher" : "Ver todas"}
        </button>
      )}
      <div className="album-collections-bar">
        {overflow && !expanded && (
          <button className="album-scroll" type="button" aria-label="Coleções anteriores" aria-controls={listId}
            aria-disabled={!edges.left} onClick={() => edges.left && scroll(-1)}>
            <ChevronLeft size={19} aria-hidden="true" />
          </button>
        )}
        <div className="album-collections-window" data-left={!expanded && edges.left} data-right={!expanded && edges.right}>
          <div className="album-collections-rail" ref={rail} onScroll={(event) => updateEdges(event.currentTarget)}>
            <div id={listId} className="album-collections" ref={track} role="group" aria-label="Coleções">
              {choices.map((choice) => (
                <button key={choice.id} type="button" ref={active === choice.id ? selected : undefined}
                  aria-pressed={active === choice.id}
                  onFocus={(event) => {
                    if (!expanded && rail.current) revealChip(rail.current, event.currentTarget);
                  }}
                  onClick={() => { onSelect(choice.id); setExpanded(false); }}>
                  {choice.name}
                  {"count" in choice && <span aria-hidden="true">{choice.count}</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
        {overflow && !expanded && (
          <button className="album-scroll" type="button" aria-label="Mais coleções" aria-controls={listId}
            aria-disabled={!edges.right} onClick={() => edges.right && scroll(1)}>
            <ChevronRight size={19} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
