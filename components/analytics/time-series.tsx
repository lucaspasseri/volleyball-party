"use client";

import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import type { ChartData } from "@/lib/analytics/reporting/chart-data";
import { number } from "@/lib/analytics/reporting/presentation";
import styles from "@/app/admin/analytics/report.module.css";

function axisStep(max: number) {
  const target = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(target, 1)));
  return magnitude * ([1, 2, 5, 10].find((step) => step * magnitude >= target) ?? 1);
}

const readCount = (value: number | null) => value === null ? "Sem dado disponível" : number(value);

export function TimeSeries({ data, description = "Visitantes e sessões são contados uma vez por intervalo." }: {
  data: ChartData;
  description?: string;
}) {
  const id = useId();
  const chart = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [seriesId, setSeriesId] = useState(data.series[0].id);
  const [selected, setSelected] = useState<number | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const series = data.series.find(({ id }) => id === seriesId) ?? data.series[0];
  const { values } = series;
  const last = values.length - 1;
  const active = selected === null ? null : Math.min(selected, last);

  useEffect(() => {
    const element = chart.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(1, entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const highest = Math.max(0, ...values.map((value) => value ?? 0));
  const step = axisStep(highest);
  const scaleMax = Math.max(step, Math.ceil(highest / step) * step);
  const left = number(scaleMax).length * 7 + 13;
  const right = Math.max(left + 1, width - 13);
  const height = width < 520 ? 205 : 254;
  const top = 14;
  const bottom = height - 32;
  const x = (index: number) => last ? left + (index / last) * (right - left) : (left + right) / 2;
  const y = (value: number) => bottom - (value / scaleMax) * (bottom - top);

  const segments: { first: number; last: number; line: string }[] = [];
  values.forEach((value, index) => {
    if (value === null) return;
    const point = `${x(index)} ${y(value)}`;
    const segment = segments.at(-1);
    if (segment?.last === index - 1) {
      segment.last = index;
      segment.line += ` L${point}`;
    } else {
      segments.push({ first: index, last: index, line: `M${point}` });
    }
  });
  const activeValue = active === null ? null : values[active];
  const labelCount = Math.min(values.length, Math.max(2, Math.min(8, Math.floor(width / 105))));
  const labels = Array.from({ length: labelCount }, (_, index) =>
    labelCount === 1 ? 0 : Math.round(last * index / (labelCount - 1)),
  );

  function selectInterval(event: PointerEvent<SVGSVGElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const coordinate = (event.clientX - bounds.left) * width / bounds.width;
    setSelected(Math.max(0, Math.min(last, Math.round((coordinate - left) / (right - left) * last))));
  }

  return (
    <section className={styles.panel} aria-labelledby={`${id}-title`}>
      <div className={styles.panelHeader}>
        <div>
          <h2 id={`${id}-title`}>Atividade ao longo do tempo</h2>
          <p>{description}</p>
        </div>
        <label className={styles.seriesPicker}>
          Série ou tipo de evento
          <select value={series.id} onChange={(event) => setSeriesId(event.target.value)}>
            {data.series.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
      </div>
      <div className={styles.chart} ref={chart}>
        <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img"
          aria-label={`${series.label} ao longo do tempo`}
          onPointerMove={selectInterval} onPointerDown={selectInterval}
          onPointerLeave={(event) => { if (!keyboard && event.pointerType !== "touch") setSelected(null); }}>
          <defs>
            <linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#168177" stopOpacity=".21" />
              <stop offset="100%" stopColor="#168177" stopOpacity=".025" />
            </linearGradient>
          </defs>
          {Array.from({ length: scaleMax / step + 1 }, (_, index) => index * step).map((value) => (
            <g key={value}>
              <line x1={left} x2={right} y1={y(value)} y2={y(value)} stroke="#e4ebe7" />
              <text x={left - 9} y={y(value)} dy=".34em" textAnchor="end">{number(value)}</text>
            </g>
          ))}
          {segments.map(({ first, last, line }) => (
            <g key={first}>
              <path d={`${line} L${x(last)} ${bottom} L${x(first)} ${bottom} Z`} fill={`url(#${id}-fill)`} />
              <path d={line} stroke="#14766d" strokeWidth="2.5" strokeLinejoin="round" fill="none" />
              {first === last && <circle cx={x(first)} cy={y(values[first] ?? 0)} r="4" fill="#14766d" />}
            </g>
          ))}
          {active !== null && (
            <>
              <line x1={x(active)} x2={x(active)} y1={top} y2={bottom} stroke="#65817b" strokeDasharray="3 4" />
              {activeValue !== null && <circle cx={x(active)} cy={y(activeValue)} r="5" fill="#14766d" stroke="white" strokeWidth="2" />}
            </>
          )}
          {labels.map((index) => (
            <text key={index} x={x(index)} y={bottom + 22}
              textAnchor={last && index === 0 ? "start" : last && index === last ? "end" : "middle"}>
              {data.buckets[index].short}
            </text>
          ))}
        </svg>
        {active !== null && (
          <div className={styles.chartTooltip} aria-hidden="true" style={{
            left: Math.max(0, Math.min(x(active) - 72, width - 174)),
          }}>
            <span>{data.buckets[active].full}</span>
            <strong>{readCount(activeValue)}</strong>
          </div>
        )}
      </div>
      {highest === 0 && <p className={styles.note}>{segments.length
        ? "Sem registros para esta série no período."
        : "Sem dados disponíveis para esta série no período."}</p>}
      {last > 0 && (
        <label className={styles.chartScrubber}>
          Explorar intervalos
          <input type="range" min="0" max={last} value={active ?? 0}
            aria-valuetext={`${data.buckets[active ?? 0].full}, ${readCount(values[active ?? 0])}`}
            onFocus={() => { setKeyboard(true); setSelected(active ?? 0); }}
            onBlur={() => { setKeyboard(false); setSelected(null); }}
            onChange={(event) => setSelected(event.target.valueAsNumber)} />
        </label>
      )}
      <details className={styles.details}>
        <summary>Ver dados em tabela</summary>
        <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Dados por intervalo">
          <table>
            <thead><tr><th scope="col">Intervalo</th><th scope="col">{series.label}</th></tr></thead>
            <tbody>{data.buckets.map(({ full }, index) => (
              <tr key={full}><th scope="row">{full}</th><td>{readCount(values[index])}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
