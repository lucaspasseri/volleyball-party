"use client";

import { useState, type KeyboardEvent } from "react";
import { scaleLinear } from "d3-scale";
import { stageLabels, type JourneyReport, type Stage } from "@/lib/analytics/behavioral/journeys";
import { percent } from "./metric";
import styles from "@/app/admin/analytics/behavioral/behavioral.module.css";
import shared from "@/app/admin/analytics/report.module.css";

const colors: Record<Stage, string> = {
  invitation: "#197466", details: "#8d6024", location: "#487096", rsvp: "#b55944",
  list: "#4b7350", playground: "#4863a1", completed: "#197069", ended: "#637779", other: "#737477",
};
type Node = { id: string; index: number; stage: Stage; count: number; x: number; y: number; height: number };
type Connection = { id: string; source: Node; target: Node; count: number; path: string };
const nodeId = (index: number, stage: Stage) => `${index}/${stage}`;
const linkId = (source: string, target: string) => `${source}-${target}`;

function layout(paths: JourneyReport["paths"]) {
  const nodes = new Map<string, Node>();
  const connections = new Map<string, Connection>();
  for (const { stages, count } of paths) {
    let prior: Node | undefined;
    stages.forEach((stage, index) => {
      const id = nodeId(index, stage);
      const node = nodes.get(id) ?? { id, index, stage, count: 0, x: 0, y: 0, height: 0 };
      node.count += count;
      nodes.set(id, node);
      if (prior) {
        const key = linkId(prior.id, node.id);
        const link = connections.get(key) ?? { id: key, source: prior, target: node, count: 0, path: "" };
        link.count += count;
        connections.set(key, link);
      }
      prior = node;
    });
  }

  const columns = Array.from({ length: Math.max(1, ...paths.map(path => path.stages.length)) }, (_, index) =>
    [...nodes.values()].filter(node => node.index === index).sort((a, b) => a.stage.localeCompare(b.stage)));
  const nodeWidth = 13;
  const width = Math.max(360, columns.length * 156);
  const height = 294;
  const gap = 20;
  const unit = Math.min(...columns.map(column => (height - 32 - gap * Math.max(0, column.length - 1)) /
    Math.max(1, column.reduce((n, node) => n + node.count, 0))));
  const yScale = scaleLinear().domain([0, 1]).range([0, unit]);
  columns.forEach((column, index) => {
    const total = column.reduce((n, node) => n + yScale(node.count), 0) + gap * Math.max(0, column.length - 1);
    let top = (height - total) / 2;
    for (const node of column) {
      node.x = index * ((width - 156) / Math.max(1, columns.length - 1)) + 12;
      node.y = top;
      node.height = yScale(node.count);
      top += node.height + gap;
    }
  });

  const incoming = new Map<string, number>();
  const outgoing = new Map<string, number>();
  const links = [...connections.values()].sort((a, b) => a.source.y - b.source.y || a.target.y - b.target.y);
  for (const link of links) {
    const { source, target, count } = link;
    const left = source.x + nodeWidth;
    const right = target.x;
    const middle = (left + right) / 2;
    const sourceTop = source.y + (outgoing.get(source.id) ?? 0);
    const targetTop = target.y + (incoming.get(target.id) ?? 0);
    const thickness = yScale(count);
    outgoing.set(source.id, sourceTop - source.y + thickness);
    incoming.set(target.id, targetTop - target.y + thickness);
    link.path = `M${left},${sourceTop} C${middle},${sourceTop} ${middle},${targetTop} ${right},${targetTop}
      L${right},${targetTop + thickness} C${middle},${targetTop + thickness} ${middle},${sourceTop + thickness} ${left},${sourceTop + thickness} Z`;
  }
  return { nodes: [...nodes.values()], links, width, height, nodeWidth };
}

export function Sankey({ report, unit }: { report: JourneyReport; unit: "visitor" | "session" }) {
  const graph = layout(report.paths);
  const [hovered, hover] = useState<string>();
  const [selected, select] = useState<string>();
  const focus = hovered ?? selected;
  const node = graph.nodes.find(node => node.id === focus);
  const link = graph.links.find(link => link.id === focus);
  const relatedItems = new Set<string>();
  if (focus) {
    for (const { stages } of report.paths) {
      const nodes = stages.map((stage, index) => nodeId(index, stage));
      const links = nodes.slice(1).map((target, index) => linkId(nodes[index], target));
      if (nodes.includes(focus) || links.includes(focus)) {
        for (const id of [...nodes, ...links]) relatedItems.add(id);
      }
    }
  }
  const units = unit === "session" ? "sessões" : "navegadores";
  const total = report.measured.state === "ok" ? report.measured.value : 0;
  const toggle = (id: string) => select(previous => previous === id ? undefined : id);
  function keyboard(event: KeyboardEvent, id: string) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggle(id);
    }
    if (event.key === "Escape") {
      select(undefined);
      hover(undefined);
    }
  }
  const relative = (count: number, base = total) => `${count} ${units} · ${percent.format(base ? count / base : 0)}`;
  const linkLabel = (link: Connection) =>
    `${stageLabels[link.source.stage]} → ${stageLabels[link.target.stage]} · ${relative(link.count, link.source.count)} da origem`;
  const nodeLabel = (node: Node) => `Etapa ${node.index + 1} · ${stageLabels[node.stage]} · ${relative(node.count)}`;

  if (!graph.nodes.length) return <p className={styles.notice}>{report.measured.state === "suppressed"
    ? "Percursos protegidos pelo tamanho da amostra." : "Sem etapas observadas neste período."}</p>;

  return (
    <>
      <div className={styles.sankeyReadout} aria-live="polite">
        {link ? linkLabel(link) : node ? nodeLabel(node) : "Selecione uma etapa ou transição para destacar suas conexões."}
        {selected && <button type="button" onClick={() => select(undefined)}>Limpar destaque</button>}
      </div>
      <div className={styles.sankeyScroll} role="region" aria-label="Diagrama de fluxos" tabIndex={0}>
        <svg viewBox={`0 0 ${graph.width} ${graph.height}`} style={{ minWidth: Math.min(graph.width, 1080) }}
          preserveAspectRatio="xMinYMid meet"
          aria-label="Transições por posição no percurso">
          {graph.links.map(item => {
            const related = !focus || relatedItems.has(item.id);
            return <path key={item.id} d={item.path} fill={colors[item.source.stage]} opacity={related ? focus ? .7 : .42 : .10}
              tabIndex={0} role="button" aria-pressed={selected === item.id} aria-label={linkLabel(item)}
              onPointerEnter={() => hover(item.id)} onPointerLeave={() => hover(undefined)}
              onFocus={() => hover(item.id)} onBlur={() => hover(undefined)}
              onClick={() => toggle(item.id)} onKeyDown={event => keyboard(event, item.id)} />;
          })}
          {graph.nodes.map(item => {
            const related = !focus || relatedItems.has(item.id);
            return <g key={item.id} tabIndex={0} role="button" aria-pressed={selected === item.id} aria-label={nodeLabel(item)}
              opacity={related ? 1 : .34}
              onPointerEnter={() => hover(item.id)} onPointerLeave={() => hover(undefined)}
              onFocus={() => hover(item.id)} onBlur={() => hover(undefined)}
              onClick={() => toggle(item.id)} onKeyDown={event => keyboard(event, item.id)}>
              <rect x={item.x} y={item.y} width={graph.nodeWidth} height={item.height} rx="2" fill={colors[item.stage]} />
              <text x={item.x + 20} y={item.y + Math.min(14, item.height)}>{stageLabels[item.stage]}</text>
            </g>;
          })}
        </svg>
      </div>
      <details className={shared.details}>
        <summary>Ver transições em tabela</summary>
        <div className={shared.tableWrap} tabIndex={0} role="region" aria-label="Transições por etapa">
          <table>
            <thead><tr><th scope="col">Etapa de origem</th><th scope="col">Destino</th><th scope="col">Contagem</th><th scope="col">% da origem</th></tr></thead>
            <tbody>{graph.links.map(link => <tr key={link.id}>
              <th scope="row">{link.source.index + 1} · {stageLabels[link.source.stage]}</th>
              <td>{stageLabels[link.target.stage]}</td><td>{link.count}</td><td>{percent.format(link.count / link.source.count)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {!graph.links.length && <p className={shared.note}>Sem transições publicáveis.</p>}
      </details>
    </>
  );
}
