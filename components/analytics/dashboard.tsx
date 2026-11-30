import Link from "next/link";
import { Activity, ArrowUpRight, ChartNoAxesColumnIncreasing, ClipboardCheck, Eye, Layers3, MousePointer2, Repeat2, Timer, UsersRound } from "lucide-react";
import { stickers, stickerCollections } from "@/lib/stickers";
import { prepareChart } from "@/lib/analytics/reporting/chart-data";
import type { AnalyticsReport } from "@/lib/analytics/reporting/contract";
import { sectionLabels, type ReportFilters } from "@/lib/analytics/reporting/filters";
import { calculateMetrics, overviewCards, ratio } from "@/lib/analytics/reporting/metrics";
import { duration, number, percent } from "@/lib/analytics/reporting/presentation";
import { BarList } from "./bar-list";
import { TimeSeries } from "./time-series";
import styles from "@/app/admin/analytics/report.module.css";

const icons = [Eye, UsersRound, Layers3, Repeat2, Timer, ClipboardCheck, ChartNoAxesColumnIncreasing, Eye, MousePointer2];

function StatList({ stats }: { stats: { label: string; value: string; detail?: string }[] }) {
  return (
    <dl className={styles.statList}>
      {stats.map(({ label, value, detail }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
          {detail && <dd className={styles.statDetail}>{detail}</dd>}
        </div>
      ))}
    </dl>
  );
}

function SectionReport({ report }: { report: AnalyticsReport }) {
  const rows = report.sections.toSorted((a, b) =>
    b.exposed - a.exposed || sectionLabels[a.section].localeCompare(sectionLabels[b.section], "pt-BR"),
  );
  return (
    <section className={styles.panel} aria-labelledby="sections-title">
      <div className={styles.panelHeader}>
        <div>
          <h2 id="sections-title">Seções e navegação</h2>
          <p>Alcance entre {number(report.overview.sessions)} sessões rastreadas. A exposição mede visibilidade na tela.</p>
        </div>
      </div>
      <div className={styles.sectionGrid}>
        <div>
          <h3>Alcance por seção</h3>
          <BarList maximum={report.overview.sessions} rows={rows.map(({ section, exposed }) => ({
            label: sectionLabels[section],
            value: exposed,
            formatted: `${number(exposed)} · ${percent(ratio(exposed, report.overview.sessions))}`,
          }))} />
        </div>
        <div>
          <h3>Cliques por destino</h3>
          <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Navegação por destino">
            <table>
              <thead>
                <tr><th scope="col">Destino</th><th scope="col">Cliques</th><th scope="col">Sessões</th><th scope="col">Cliques atribuídos</th></tr>
              </thead>
              <tbody>
                {rows.toSorted((a, b) => b.clicks - a.clicks).map(({ section, clicks, clickSessions, reached, eligible }) => (
                  <tr key={section}>
                    <th scope="row">{sectionLabels[section]}</th>
                    <td>{number(clicks)}</td><td>{number(clickSessions)}</td>
                    <td>{number(reached)} / {number(eligible)} <small>({percent(ratio(reached, eligible))})</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={styles.note}>O último clique elegível antes da primeira exposição ao destino recebe a atribuição. Consideramos a mesma sessão e o período selecionado. Empates ficam sem atribuição.</p>
        </div>
      </div>
      <div className={styles.engagement}>
        <h3>Interações por seção</h3>
        <p className={styles.note}>A cobertura de ações é específica de Presença e Expectativas. Em Presença, contamos revelação da lista ou ação no RSVP. Em Expectativas, abertura do seletor ou ação com figurinhas.</p>
        <BarList maximum={1} rows={rows.filter(({ section }) => section === "presenca" || section === "expectativas")
          .map(({ section, exposed, engaged, exposedAndEngaged }) => {
            const rate = ratio(exposedAndEngaged, exposed);
            return {
              label: `${sectionLabels[section]} · ${number(engaged)} sessões com interação`, value: rate ?? 0,
              formatted: `${percent(rate)} · ${number(exposedAndEngaged)}/${number(exposed)} expostas`,
            };
          })} />
        <p className={styles.note}>Sessões com exposição e interação na mesma seção, sobre as sessões expostas. A associação mede atividades diferentes em cada seção.</p>
      </div>
    </section>
  );
}

function GuestListReport({ report, metrics }: { report: AnalyticsReport; metrics: ReturnType<typeof calculateMetrics> }) {
  const { guestList: list, eventCounts } = report;
  return (
    <section className={styles.panel} aria-labelledby="guest-list-title">
      <div className={styles.panelHeader}>
        <div>
          <h2 id="guest-list-title">Lista de confirmações</h2>
          <p>Exposições ao bloco da lista e aberturas bem-sucedidas.</p>
        </div>
      </div>
      <StatList stats={[
        { label: "Visitantes expostos", value: number(list.exposed) },
        { label: "Visitantes que revelaram", value: number(list.revealed) },
        { label: "Revelações", value: number(eventCounts.confirmation_list_revealed ?? 0), detail: `${number(list.repeatedReveals)} após a primeira por visitante` },
        { label: "Taxa de revelação", value: percent(metrics.listRate), detail: `${number(list.exposedAndRevealed)} de ${number(list.exposed)} expostos` },
        { label: "Tempo médio até revelar", value: duration(list.meanSeconds), detail: `${number(list.paired)} visitantes com sequência na mesma sessão` },
      ]} />
      <div className={styles.sectionGrid}>
        <div>
          <h3>Conversão de RSVP por grupo</h3>
          <BarList maximum={1} rows={[
            { label: "Revelaram a lista", value: metrics.revealedConversion ?? 0,
              formatted: `${percent(metrics.revealedConversion)} · ${number(list.revealedConverted)}/${number(list.revealed)}` },
            { label: "Expostos sem revelação", value: metrics.unrevealedConversion ?? 0,
              formatted: `${percent(metrics.unrevealedConversion)} · ${number(list.unrevealedConverted)}/${number(metrics.unrevealed)}` },
          ]} />
          <p className={styles.note}>Conversões rastreadas sobre o total de visitantes em cada grupo. Comparação observacional, sujeita a diferenças entre os grupos e à perda de eventos.</p>
        </div>
        <div>
          <h3>RSVPs em relação à primeira revelação</h3>
          <StatList stats={[
            { label: "Antes", value: number(list.before) },
            { label: "Depois", value: number(list.after) },
            { label: "Mesmo horário", value: number(list.tied) },
          ]} />
          <p className={styles.note}>Eventos de RSVP dos {number(list.revealed)} visitantes que abriram a lista no período. Horários iguais deixam a ordem indeterminada.</p>
        </div>
      </div>
    </section>
  );
}

function PlaygroundReport({ report, metrics }: { report: AnalyticsReport; metrics: ReturnType<typeof calculateMetrics> }) {
  const { playground, eventCounts } = report;
  const stickerLabel = (id: string) => id === "personalized" ? "Personalizada" : stickers[id as keyof typeof stickers]?.name ?? id;
  const collectionLabel = (id: string) => id === "personalized" ? "Personalizadas" : stickerCollections.find((collection) => collection.id === id)?.name ?? id;
  return (
    <section className={styles.panel} aria-labelledby="playground-title">
      <div className={styles.panelHeader}>
        <div>
          <h2 id="playground-title">Praia de figurinhas</h2>
          <p>Histórico de interações. Uma figurinha pode gerar vários eventos ao longo do tempo.</p>
        </div>
        <Link className={styles.inlineLink} href="/#expectativas">Ver praia atual <ArrowUpRight aria-hidden="true" size={15} /></Link>
      </div>
      <StatList stats={[
        { label: "Visitantes expostos", value: number(playground.visitors) },
        { label: "Visitantes que interagiram", value: number(playground.interactors) },
        { label: "Taxa de participação", value: percent(metrics.playgroundRate), detail: `${number(playground.participants)} de ${number(playground.visitors)} expostos` },
        { label: "Seleções", value: number(eventCounts.sticker_selected ?? 0) },
        { label: "Colocações concluídas", value: number(eventCounts.sticker_placed ?? 0) },
        { label: "Reposicionamentos", value: number(eventCounts.sticker_repositioned ?? 0) },
        { label: "Remoções", value: number(eventCounts.sticker_removed ?? 0) },
      ]} />
      <div className={styles.sectionGrid}>
        <div>
          <h3>Figurinhas mais selecionadas</h3>
          <BarList empty="Nenhuma figurinha selecionada." rows={playground.stickers.map(({ sticker, selections }) => ({
            label: stickerLabel(sticker), value: selections,
          }))} />
        </div>
        <div>
          <h3>Seleções por coleção</h3>
          <BarList empty="Nenhuma coleção selecionada." rows={playground.collections.map(({ collection, selections }) => ({
            label: collectionLabel(collection), value: selections,
          }))} />
        </div>
      </div>
    </section>
  );
}

export function Dashboard({ report, filters }: { report: AnalyticsReport; filters: ReportFilters }) {
  const { overview } = report;
  const metrics = calculateMetrics(report);
  const cards = overviewCards(report, metrics);
  return (
    <div className={styles.report}>
      <section aria-labelledby="overview-title">
        <div className={styles.overviewHeader}>
          <h2 id="overview-title">Visão geral</h2>
          <span><Activity aria-hidden="true" size={15} /> Métricas com consentimento</span>
        </div>
        <dl className={styles.kpis}>
          {cards.map(({ label, value, detail }, index) => {
            const Icon = icons[index];
            return (
              <div key={label}>
                <dt><span className={styles.metricIcon}><Icon size={15} aria-hidden="true" /></span>{label}</dt>
                <dd>{value}</dd>
                <dd className={styles.metricDetail}>{detail}</dd>
              </div>
            );
          })}
          <div className={styles.saved}>
            <dt><span className={styles.metricIcon}><ClipboardCheck size={15} aria-hidden="true" /></span>Respostas salvas</dt>
            <dd>{number(overview.savedRsvps)}</dd>
            <dd className={styles.metricDetail}>Registros criados no período, com ou sem consentimento.</dd>
          </div>
        </dl>
        <details className={styles.coverage}>
          <summary>Como interpretar os números</summary>
          <p>O rastreamento depende de consentimento e entrega dos eventos. Um visitante representa um navegador identificado. Sessões podem atravessar intervalos e alguns eventos podem chegar sem a etapa anterior. Uma taxa sem denominador aparece como “—”.</p>
          <p>Uma resposta salva pode indicar presença, ausência ou dúvida. O total inclui respostas ocultas e usa a data de criação do registro. O RSVP rastreado usa a data do evento registrado após uma gravação com consentimento.</p>
        </details>
      </section>
      {overview.events === 0 ? (
        <div className={styles.placeholder} role="status">
          <h2>Nenhum evento rastreado neste recorte</h2>
          <p>Altere as datas ou escolha todas as seções para ampliar o período de análise.</p>
        </div>
      ) : (
        <>
          <TimeSeries key={`${filters.from}/${filters.to}/${filters.grain}/${filters.section ?? ""}`} data={prepareChart(report, filters.grain)} />
          <SectionReport report={report} />
          <GuestListReport report={report} metrics={metrics} />
          <PlaygroundReport report={report} metrics={metrics} />
          <section className={styles.panel} aria-labelledby="event-types-title">
            <div className={styles.panelHeader}>
              <div><h2 id="event-types-title">Distribuição de eventos</h2><p>{number(overview.events)} eventos registrados no recorte.</p></div>
            </div>
            <details className={styles.details}>
              <summary>Ver volume por tipo de evento</summary>
              <BarList rows={metrics.events.toSorted((a, b) => b.value - a.value)} />
            </details>
          </section>
        </>
      )}
    </div>
  );
}
