"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Grid2X2, Map as MapIcon, ScanLine } from "lucide-react";
import { scaleSqrt } from "d3-scale";
import { number } from "@/lib/analytics/reporting/presentation";
import type { SpatialLayer, SpatialReport } from "@/lib/analytics/spatial/contract";
import { spatialHref, spatialScenes, type SpatialFilters } from "@/lib/analytics/spatial/filters";
import { cellPosition, densityColors, heatContours, project, zonePath } from "@/lib/analytics/spatial/visualization";
import reportStyles from "@/app/admin/analytics/report.module.css";
import styles from "@/app/admin/analytics/spatial/spatial.module.css";

const modes = [
  { id: "heat", label: "Calor", icon: MapIcon },
  { id: "scatter", label: "Pontos", icon: ScanLine },
  { id: "movement", label: "Movimentos", icon: ArrowLeftRight },
  { id: "zones", label: "Zonas", icon: Grid2X2 },
] as const;
const layerLabels = {
  sticker_placed: "Colocações no período",
  sticker_repositioned: "Destinos de reposicionamentos",
  latest: "Últimas posições observadas",
} satisfies Record<SpatialLayer, string>;
const layerDescriptions = {
  sticker_placed: "Destinos das colocações e trocas de figurinha registradas no período.",
  sticker_repositioned: "Destinos dos reposicionamentos registrados no período.",
  latest: "Último registro elegível no período para cada colocação identificada. Uma remoção registrada retira a posição desta camada.",
} satisfies Record<SpatialLayer, string>;

type MapData = Pick<SpatialReport, "zones" | "grid" | "cells" | "zoneCounts" | "transitions">;

export function SceneMap({ report, filters }: { report: MapData; filters: SpatialFilters }) {
  const marker = useId();
  const router = useRouter();
  const [mode, setMode] = useState<(typeof modes)[number]["id"]>("heat");
  const [preferredLayer, setLayer] = useState<SpatialLayer>("sticker_placed");
  const [bandwidth, setBandwidth] = useState(62);
  const dotRefs = useRef<(SVGCircleElement | null)[]>([]);
  const [focusedDot, setFocusedDot] = useState(0);
  const query = spatialHref(filters);
  const [inspection, setInspection] = useState<{ query: string; text: string } | null>(null);
  const inspect = (text: string) => setInspection({ query, text });
  const scene = spatialScenes[filters.scene];
  const layers = (Object.keys(layerLabels) as SpatialLayer[]).filter((layer) =>
    !filters.event || layer === filters.event ||
    (layer === "latest" && (filters.event === "sticker_placed" || filters.event === "sticker_repositioned")));
  const layer = layers.includes(preferredLayer) ? preferredLayer : layers[0];
  const cells = useMemo(() => report.cells.filter((cell) => cell.layer === layer), [report.cells, layer]);
  const contours = useMemo(() => mode === "heat" ? heatContours(cells, report.grid, scene, bandwidth) : [],
    [mode, cells, report.grid, scene, bandwidth]);
  const dotIndex = Math.min(focusedDot, cells.length - 1);
  const radius = scaleSqrt().domain([0, Math.max(3, ...cells.map(({ total }) => total))]).range([10, 35]);
  const zones = new Map(report.zones.map((zone) => [zone.id, zone]));
  const arrows = report.transitions.filter(({ origin, destination }) => origin !== destination).slice(0, 8);
  const thickness = scaleSqrt().domain([0, arrows[0]?.total ?? 3]).range([3, 14]);
  const layerMode = mode === "heat" || mode === "scatter";

  function zoneDescription(id: NonNullable<SpatialFilters["zone"]>) {
    const label = zones.get(id)?.label ?? id;
    const placements = report.zoneCounts.find(({ zone, name }) => zone === id && name === "sticker_placed");
    const movements = report.zoneCounts.find(({ zone, name }) => zone === id && name === "sticker_repositioned");
    return `${label} · ${placements ? number(placements.total) : "—"} colocações · ${movements ? number(movements.total) : "—"} reposicionamentos de chegada`;
  }

  const selectedZone = filters.zone ? zoneDescription(filters.zone) : null;
  const description = mode === "heat"
    ? (cells.length ? "Densidade relativa das posições registradas. Ajuste a suavização para explorar os agrupamentos." : "Sem densidade disponível para esta camada e estes filtros.")
    : mode === "scatter"
      ? (cells.length ? "Cada ponto representa uma célula da cena. Use as setas para percorrer os pontos e consultar os totais." : "Sem pontos disponíveis para esta camada e estes filtros.")
      : mode === "movement"
        ? (arrows.length ? "As setas mostram os oito trajetos mais frequentes entre zonas. A tabela inclui também movimentos na mesma zona." : "Sem trajetos disponíveis entre zonas para estes filtros.")
        : "Selecione uma zona para aplicar o filtro de destino. A tabela abaixo inclui Outras áreas.";

  function handleDotKey(event: KeyboardEvent<SVGCircleElement>, index: number) {
    const last = cells.length - 1;
    const positions: Record<string, number> = {
      ArrowLeft: Math.max(0, index - 1), ArrowUp: Math.max(0, index - 1),
      ArrowRight: Math.min(last, index + 1), ArrowDown: Math.min(last, index + 1),
      Home: 0, End: last,
    };
    if (!Object.hasOwn(positions, event.key)) return;
    event.preventDefault();
    dotRefs.current[positions[event.key]]?.focus();
  }

  function handleZoneKey(event: KeyboardEvent<SVGPathElement>, href: string) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    setInspection(null);
    router.push(href, { scroll: false });
  }

  return (
    <section aria-labelledby="spatial-map-title" className={`${reportStyles.panel} ${styles.mapPanel}`}>
      <div className={`${reportStyles.panelHeader} ${styles.mapHeader}`}>
        <div><h2 id="spatial-map-title">Mapa da praia</h2><p>Atividade registrada no cenário {scene.label}</p></div>
        <div role="group" aria-label="Modo de visualização" className={styles.modes}>
          {modes.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" aria-pressed={mode === id} onClick={() => { setMode(id); setInspection(null); }}>
              <Icon size={16} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
      </div>
      {layerMode && layers.length > 0 && (
        <div className={styles.mapControls}>
          <label>Camada
            <select value={layer} onChange={(event) => {
              setLayer(event.target.value as SpatialLayer);
              setInspection(null);
              setFocusedDot(0);
            }}>
              {layers.map((id) => <option key={id} value={id}>{layerLabels[id]}</option>)}
            </select>
          </label>
          {mode === "heat" && (
            <label>Suavização
              <input type="range" min={30} max={120} step={2} value={bandwidth}
                aria-valuetext={`${bandwidth} pixels no cenário`}
                onChange={(event) => setBandwidth(event.target.valueAsNumber)} />
            </label>
          )}
        </div>
      )}
      <div className={styles.stage}>
        <svg viewBox={`0 0 ${scene.width} ${scene.height}`} role="group" aria-label="Cenário de Copacabana">
          <image href={scene.image} width={scene.width} height={scene.height} />
          {mode === "heat" && contours.map((contour) => (
            <path key={contour.value} d={contour.path} fill={contour.color} fillOpacity=".31" />
          ))}
          {mode === "scatter" && cells.map((cell, index) => {
            const { x, y } = cellPosition(cell, report.grid, scene);
            const text = `Célula ${cell.col + 1} × ${cell.row + 1} · ${number(cell.total)} posições`;
            return (
              <circle key={`${cell.col}-${cell.row}`} cx={x} cy={y} r={radius(cell.total)}
                ref={(node) => { dotRefs.current[index] = node; }} tabIndex={dotIndex === index ? 0 : -1}
                aria-label={text} className={styles.dot} onPointerEnter={() => inspect(text)}
                onFocus={() => { setFocusedDot(index); inspect(text); }} onClick={() => inspect(text)}
                onKeyDown={(event) => handleDotKey(event, index)}>
                <title>{text}</title>
              </circle>
            );
          })}
          {mode === "movement" && (
            <>
              <defs>
                <marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="3" markerHeight="3" orient="auto">
                  <path d="M0,0 L10,5 L0,10 Z" fill="#72386c" />
                </marker>
              </defs>
              {[...arrows].reverse().map(({ origin, destination, total }) => {
                const from = zones.get(origin);
                const to = zones.get(destination);
                if (!from || !to) return null;
                const a = project(from.anchor, scene);
                const b = project(to.anchor, scene);
                const start = { x: a.x * .94 + b.x * .06, y: a.y * .94 + b.y * .06 };
                const end = { x: b.x * .94 + a.x * .06, y: b.y * .94 + a.y * .06 };
                const mid = { x: (a.x + b.x) / 2 + (a.y - b.y) * .18, y: (a.y + b.y) / 2 + (b.x - a.x) * .18 };
                const path = `M${start.x},${start.y} Q${mid.x},${mid.y} ${end.x},${end.y}`;
                const text = `${from.label} → ${to.label} · ${number(total)} reposicionamentos`;
                return (
                  <g key={`${origin}-${destination}`} tabIndex={0} aria-label={text} className={styles.arrow}
                    onPointerEnter={() => inspect(text)} onFocus={() => inspect(text)} onClick={() => inspect(text)}>
                    <title>{text}</title>
                    <path d={path} stroke="transparent" strokeWidth="32" fill="none" />
                    <path d={path} stroke="#fffaf0" strokeWidth={thickness(total) + 5} fill="none" />
                    <path d={path} stroke="#72386c" strokeWidth={thickness(total)} fill="none" markerEnd={`url(#${marker})`} />
                  </g>
                );
              })}
            </>
          )}
          {mode === "zones" && [...report.zones].reverse().filter(({ rings }) => rings.length).map(({ id, rings }) => {
            const href = spatialHref({ ...filters, zone: filters.zone === id ? null : id });
            const text = zoneDescription(id);
            return (
              <path key={id} d={zonePath(rings, scene)} className={styles.zoneShape} role="button"
                tabIndex={0} aria-label={text} aria-pressed={filters.zone === id}
                onPointerEnter={() => inspect(text)} onFocus={() => inspect(text)}
                onClick={() => { setInspection(null); router.push(href, { scroll: false }); }}
                onKeyDown={(event) => handleZoneKey(event, href)}>
                <title>{text}</title>
              </path>
            );
          })}
        </svg>
      </div>
      <div className={styles.mapFooter}>
        <div>
          <p>{layerMode && !layer ? "Seleções e remoções não registram uma posição de destino." : description}</p>
          {layerMode && layer && <p className={reportStyles.note}>{layerDescriptions[layer]} Cada célula exibida reúne pelo menos três visitantes.</p>}
          <p aria-live="polite" className={styles.inspection}>{inspection?.query === query ? inspection.text : (mode === "zones" ? selectedZone : null)}</p>
        </div>
        {mode === "heat" && contours.length > 0 && (
          <div className={styles.legend} aria-label="Densidade relativa de baixa a alta">
            <span>Baixa</span><div aria-hidden="true">{densityColors.map((color) => <i key={color} style={{ backgroundColor: color }} />)}</div><span>Alta</span>
          </div>
        )}
      </div>
    </section>
  );
}
