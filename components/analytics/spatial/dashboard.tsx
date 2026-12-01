import Link from "next/link";
import { BarChart3, Compass, MapPin, Move, Sticker, UsersRound } from "lucide-react";
import { number } from "@/lib/analytics/reporting/presentation";
import { spatialChart } from "@/lib/analytics/spatial/chart-data";
import type { SpatialReport } from "@/lib/analytics/spatial/contract";
import {
  collectionLabel, spatialHref, stickerLabel, type SpatialFilters,
} from "@/lib/analytics/spatial/filters";
import { TimeSeries } from "../time-series";
import { SceneMap } from "./scene-map";
import reportStyles from "@/app/admin/analytics/report.module.css";
import styles from "@/app/admin/analytics/spatial/spatial.module.css";

const count = (value: number | null | undefined) => value == null ? "—" : number(value);
const averageFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const perSession = (value: number | null, sessions: number | null) =>
  value === null || !sessions ? "—" : averageFormat.format(value / sessions);

export function SpatialDashboard({ report, filters }: { report: SpatialReport; filters: SpatialFilters }) {
  const { totals, visitors, sessions, interactions, grid, cells, zoneCounts, transitions } = report;
  const ready = report.status === "ready";
  const zones = report.zones.map(({ id, label }) => {
    const placements = report.zoneCounts.find(({ zone, name }) => zone === id && name === "sticker_placed")?.total;
    const moves = report.zoneCounts.find(({ zone, name }) => zone === id && name === "sticker_repositioned")?.total;
    return { id, label, placements, moves, total: (placements ?? 0) + (moves ?? 0) };
  }).sort((a, b) => b.total - a.total);
  const zoneLabels = new Map(zones.map(({ id, label }) => [id, label]));
  const maximum = Math.max(1, ...zones.flatMap(({ placements, moves }) => [placements ?? 0, moves ?? 0]));
  const kpis = [
    { label: "Participantes", value: count(visitors), icon: UsersRound, detail: `${count(sessions)} sessões participantes` },
    { label: "Colocações", value: count(totals.sticker_placed), icon: MapPin, detail: `${perSession(totals.sticker_placed, sessions)} por sessão` },
    { label: "Reposicionamentos", value: count(totals.sticker_repositioned), icon: Move, detail: `${perSession(totals.sticker_repositioned, sessions)} por sessão` },
    { label: "Interações por sessão", value: perSession(interactions, sessions), icon: BarChart3, detail: "Média por sessão participante" },
    { label: "Figurinha mais popular", value: report.stickers[0] ? stickerLabel(report.stickers[0].key) : "—", icon: Sticker,
      detail: report.stickers[0] ? `${number(report.stickers[0].total)} interações` : undefined },
    { label: "Zona mais ativa", value: zones[0]?.total ? zones[0].label : "—", icon: Compass,
      detail: "Colocações e chegadas exibidas" },
  ] as const;

  return (
    <div className={reportStyles.report}>
      <section aria-labelledby="spatial-summary">
        <div className={reportStyles.overviewHeader}><h2 id="spatial-summary">Visão geral da praia</h2></div>
        {ready ? (
          <>
            <dl className={`${reportStyles.kpis} ${styles.kpis}`}>
              {kpis.map(({ label, value, icon: Icon, detail }) => (
                <div key={label}>
                  <dt><span className={reportStyles.metricIcon}><Icon size={15} aria-hidden="true" /></span>{label}</dt>
                  <dd>{value}</dd>
                  {detail && <dd className={reportStyles.metricDetail}>{detail}</dd>}
                </div>
              ))}
            </dl>
            <p className={reportStyles.note}>Seleções {count(totals.sticker_selected)} · Remoções {count(totals.sticker_removed)}. Cada recorte exibido reúne pelo menos três visitantes.</p>
          </>
        ) : (
          <div className={reportStyles.panel} role="status">
            Não há dados suficientes para exibir métricas neste recorte. São necessários pelo menos três visitantes que permitiram métricas. Amplie as datas ou limpe os filtros.
          </div>
        )}
      </section>
      <SceneMap report={{ zones: report.zones, grid, cells, zoneCounts, transitions }} filters={filters} />
      {ready && (
        <>
          <section className={reportStyles.panel} aria-labelledby="spatial-rankings">
            <div className={reportStyles.panelHeader}><div>
              <h2 id="spatial-rankings">Popularidade das figurinhas</h2>
              <p>Interações registradas no recorte. Selecione uma figurinha ou coleção para explorar seus dados.</p>
            </div></div>
            <div className={reportStyles.sectionGrid}>
              <div><h3>Figurinhas</h3>
                <Ranking rows={report.stickers.slice(0, 8).map(({ key, total }) => ({
                  key, total, label: stickerLabel(key), active: filters.sticker === key,
                  href: spatialHref({ ...filters, sticker: filters.sticker === key ? null : key }),
                }))} />
              </div>
              <div><h3>Coleções</h3>
                <Ranking rows={report.collections.map(({ key, total }) => ({
                  key, total, label: collectionLabel(key), active: filters.collection === key,
                  href: spatialHref({ ...filters, collection: filters.collection === key ? null : key,
                    sticker: filters.collection === key ? filters.sticker : null }),
                }))} />
              </div>
            </div>
          </section>
          <TimeSeries data={spatialChart(report.activity, filters)}
            description="Interações por dia em São Paulo. Lacunas indicam datas sem dados disponíveis para a série." />
        </>
      )}
      <section className={reportStyles.panel} aria-labelledby="spatial-zones">
        <div className={reportStyles.panelHeader}><div>
          <h2 id="spatial-zones">Atividade por zona</h2>
          <p>Compare as colocações e as chegadas por reposicionamento. Selecione uma zona para filtrar o painel.</p>
        </div></div>
        <div className={reportStyles.tableWrap}>
          <table className={styles.zoneTable}>
            <thead>
              <tr><th scope="col">Zona</th><th scope="col">Colocações</th><th scope="col">Chegadas</th></tr>
            </thead>
            <tbody>{zones.map(({ id, label, placements, moves }) => (
              <tr key={id}>
                <th scope="row"><Link className={styles.crossLink} aria-current={filters.zone === id ? "true" : undefined}
                  href={spatialHref({ ...filters, zone: filters.zone === id ? null : id })} prefetch={false} scroll={false}>{label}</Link></th>
                {[placements, moves].map((value, index) => (
                  <td key={index}>{count(value)}{value !== undefined && (
                    <span className={reportStyles.barTrack} aria-hidden="true">
                      <span className={index === 1 ? styles.moveBar : undefined} style={{ width: `${value / maximum * 100}%` }} />
                    </span>
                  )}</td>
                ))}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
      {ready && (
        <section className={reportStyles.panel} aria-labelledby="spatial-transitions">
          <div className={reportStyles.panelHeader}><div>
            <h2 id="spatial-transitions">Transições entre zonas</h2>
            <p>Origem e destino registrados em cada reposicionamento, incluindo movimentos dentro de uma mesma zona.</p>
          </div></div>
          {report.transitions.length ? (
            <div className={`${reportStyles.tableWrap} ${styles.transitions}`} tabIndex={0} role="region" aria-label="Tabela de transições">
              <table>
                <thead><tr><th scope="col">Origem</th><th scope="col">Destino</th><th scope="col">Movimentos</th></tr></thead>
                <tbody>{report.transitions.map(({ origin, destination, total }) => (
                  <tr key={`${origin}-${destination}`}>
                    <td>{zoneLabels.get(origin)}</td><td>{zoneLabels.get(destination)}</td><td>{number(total)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className={reportStyles.note}>Sem transições disponíveis neste recorte.</p>}
        </section>
      )}
    </div>
  );
}

function Ranking({ rows }: { rows: { key: string; total: number; label: string; active: boolean; href: string }[] }) {
  if (!rows.length) return <p className={reportStyles.note}>Sem dados disponíveis neste recorte.</p>;
  const maximum = rows[0].total;
  return (
    <ol className={reportStyles.barList}>
      {rows.map(({ key, total, label, active, href }) => (
        <li key={key}>
          <div>
            <Link className={styles.crossLink} aria-current={active ? "true" : undefined} href={href} prefetch={false} scroll={false}>{label}</Link>
            <strong>{number(total)}</strong>
          </div>
          <span aria-hidden="true" className={reportStyles.barTrack}><span style={{ width: `${total / maximum * 100}%` }} /></span>
        </li>
      ))}
    </ol>
  );
}
