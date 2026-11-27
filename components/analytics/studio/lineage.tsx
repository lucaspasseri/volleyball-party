"use client";

import { useState } from "react";
import { scalePoint } from "d3-scale";
import { lineage } from "@/lib/analytics/studio/catalog";
import type { StudioStatus } from "@/lib/analytics/studio/contract";
import styles from "@/app/admin/analytics/data/studio.module.css";

const layers = ["Bronze", "Silver", "Gold", "Consumo"] as const;
const x = scalePoint<string>().domain(layers).range([104, 904]);
const positions = lineage.map(node => {
  const peers = lineage.filter(other => node.layer === other.layer);
  const y = scalePoint<string>().domain(peers.map(other => other.id)).range([73, 259]);
  return { ...node, x: x(node.layer)!, y: y(node.id)! };
});
const edges = positions.flatMap(target => target.sources.map(source => ({
  source: positions.find(node => node.id === source)!, target,
})));

export function Lineage({ status }: { status: Pick<StudioStatus, "publishedAt" | "pendingDays"> }) {
  const [selected, select] = useState("daily");
  const node = positions.find(node => node.id === selected)!;
  const downstream = lineage.filter(other => other.sources.includes(node.id));
  const names = (ids: readonly string[]) => ids.map(id => lineage.find(item => item.id === id)?.label).join(", ");
  return (
    <div className={styles.lineage}>
      <div className={styles.graph}>
        <svg viewBox="0 0 1008 310" role="group" aria-label="Dependências entre conjuntos de dados">
          <defs>
            <marker id="lineage-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
              <path d="M0 0L7 3.5L0 7Z" fill="context-stroke" />
            </marker>
          </defs>
          {layers.map(layer => <text key={layer} x={x(layer)} y={23} textAnchor="middle" className={styles.lane}>{layer}</text>)}
          {edges.map(({ source, target }) => {
            const start = source.x + 98;
            const end = target.x - 102;
            const middle = (start + end) / 2;
            return <path key={`${source.id}/${target.id}`}
              d={source.x === target.x ? `M ${source.x},${source.y + 18} V ${target.y - 22}`
                : `M ${start},${source.y} C ${middle},${source.y} ${middle},${target.y} ${end},${target.y}`}
              className={source.id === selected || target.id === selected ? styles.edgeActive : styles.edge}
              markerEnd="url(#lineage-arrow)" />;
          })}
          {positions.map(item => (
            <g key={item.id} role="button" tabIndex={0} aria-label={item.label}
              aria-pressed={selected === item.id} className={styles.graphNode} transform={`translate(${item.x},${item.y})`}
              onClick={() => select(item.id)} onKeyDown={event => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  select(item.id);
                }
              }}>
              <rect x="-98" y="-18" width="196" height="36" rx="6" />
              <text textAnchor="middle" dominantBaseline="central">{item.label}</text>
            </g>
          ))}
        </svg>
      </div>
      <label className={styles.nodeSelect}>Conjunto para inspecionar
        <select value={selected} onChange={event => select(event.target.value)}>
          {lineage.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      <div className={styles.nodeDetails} aria-live="polite">
        <h3>{node.label}</h3>
        <p>{node.description}</p>
        <dl>
          <div><dt>Granularidade</dt><dd>{node.grain}</dd></div>
          <div><dt>Dimensões e medidas</dt><dd>{node.measures}</dd></div>
          <div><dt>Entradas</dt><dd>{names(node.sources) || "Coleta autorizada"}</dd></div>
          <div><dt>Consumidores</dt><dd>{downstream.map(item => item.label).join(", ") || "Organizador"}</dd></div>
          <div><dt>Atualização</dt><dd>{node.refresh}</dd></div>
          {node.id === "daily" && <div><dt>Reconciliação</dt><dd>{!status.publishedAt
            ? "Aguardando publicação" : status.pendingDays ? "Publicada com dias pendentes" : "Publicação verificada"}</dd></div>}
        </dl>
      </div>
    </div>
  );
}
