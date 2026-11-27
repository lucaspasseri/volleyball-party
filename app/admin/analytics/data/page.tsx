import type { Metadata } from "next";
import Link from "next/link";
import { TimeSeries } from "@/components/analytics/time-series";
import { Lineage } from "@/components/analytics/studio/lineage";
import { StudioControls } from "@/components/analytics/studio/controls";
import { recentDates, reportZone, type ReportSearchParams } from "@/lib/analytics/reporting/filters";
import { datasets, lineage, templates } from "@/lib/analytics/studio/catalog";
import type { NamedTable } from "@/lib/analytics/studio/artifacts";
import { datasetTarget, readStudioParams, type StudioStatus } from "@/lib/analytics/studio/contract";
import { getStudioStatus, previewArtifact, type Artifact } from "@/lib/analytics/studio/server";
import shared from "../report.module.css";
import styles from "./studio.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Data Studio", robots: { index: false, follow: false } };

const inform = new Intl.DateTimeFormat("pt-BR", { timeZone: reportZone, dateStyle: "short", timeStyle: "medium" });
const timestamp = (value: string | null) => value ? inform.format(new Date(value)) : "—";
const statusLabels = {
  running: "Em execução", published: "Publicado", no_changes: "Sem alterações",
  failed: "Falhou", interrupted: "Interrompido",
};
const modeLabels = { full: "Integral", incremental: "Incremental", backfill: "Histórico" };
const metrics: Record<string, string> = {
  visitors: "Visitantes", sessions: "Sessões", events: "Eventos", active_seconds: "Segundos ativos",
  sampled_sessions: "Sessões com amostra", mean_active_seconds: "Média de segundos ativos",
  playground_visitors: "Visitantes na praia", playground_interactors: "Visitantes que interagiram",
  playground_participants: "Participantes na praia", playground_participation_rate: "Taxa de participação",
  tracked_rsvp_completions: "Conclusões de RSVP rastreadas", eligible_visitors: "Visitantes elegíveis",
  converted_visitors: "Visitantes convertidos", visitor_conversion_rate: "Conversão por visitante",
  eligible_sessions: "Sessões elegíveis", converted_sessions: "Sessões convertidas",
  session_conversion_rate: "Conversão por sessão", closed_funnel_conversion: "Conversão no funil fechado",
  open_funnel_entries: "Entradas com janela aberta", layout: "Versão da cena",
  interactions: "Interações", columns: "Colunas", rows: "Linhas",
  sticker_selected: "Seleções", sticker_placed: "Colocações",
  sticker_repositioned: "Reposicionamentos", sticker_removed: "Remoções",
};

function Overview({ data }: { data: StudioStatus }) {
  const delayed = data.oldestPendingAt &&
    Date.parse(data.observedAt) - Date.parse(data.oldestPendingAt) > 3_600_000;
  return (
    <section className={shared.panel} aria-labelledby="data-overview">
      <h2 id="data-overview">Estado dos dados</h2>
      <dl className={styles.stats}>
        <div><dt>Última publicação</dt><dd>{timestamp(data.publishedAt)}</dd></div>
        <div><dt>Execução mais recente</dt><dd>{data.runs[0] ? statusLabels[data.runs[0].status] : "—"}</dd></div>
        <div><dt>Último evento recebido</dt><dd>{timestamp(data.latestReceipt)}</dd></div>
        <div><dt>Dias pendentes</dt><dd>{data.pendingDays}</dd></div>
        <div><dt>Linhas diárias publicadas</dt><dd>{data.publishedRows}</dd></div>
        <div><dt>Conjuntos exportáveis</dt><dd>{Object.keys(datasets).length}</dd></div>
      </dl>
      <p className={styles.note} role="status">
        {!data.publishedAt ? "Atividade diária aguardando a primeira publicação."
          : data.pendingDays ? delayed ? "Publicação diária desatualizada há mais de uma hora."
            : "Há atividade diária aguardando processamento."
          : "Atividade diária atual. Reconciliação aprovada na publicação."}
      </p>
      {data.oldestPendingAt && <p className={styles.note}>Pendência mais antiga em {timestamp(data.oldestPendingAt)}.</p>}
    </section>
  );
}

function History({ runs }: { runs: StudioStatus["runs"] }) {
  return (
    <section className={shared.panel} aria-labelledby="data-runs">
      <h2 id="data-runs">Histórico do pipeline</h2>
      <p className={styles.note}>As execuções e seus totais abrangem todos os eventos.</p>
      {!runs.length ? <p className={styles.note}>Nenhuma execução registrada.</p> : (
        <div className={styles.runs}>
          {runs.map(run => (
            <details key={run.id}>
              <summary>
                <span>{modeLabels[run.mode]}</span>
                <span>{statusLabels[run.status]}</span>
                <time dateTime={run.started_at}>{timestamp(run.started_at)}</time>
              </summary>
              <dl className={styles.stats}>
                <div><dt>Execução</dt><dd className={styles.code}>{run.id}</dd></div>
                <div><dt>Versão</dt><dd>{run.version}</dd></div>
                <div><dt>Término</dt><dd>{timestamp(run.finished_at)}</dd></div>
                <div><dt>Duração</dt><dd>{run.duration_ms === null ? "—" : `${Math.round(run.duration_ms)} ms`}</dd></div>
                <div><dt>Eventos processados</dt><dd>{run.metrics?.inputEvents ?? "—"}</dd></div>
                <div><dt>Dias recalculados</dt><dd>{run.metrics?.affectedDays ?? "—"}</dd></div>
                <div><dt>Linhas de saída</dt><dd>{run.metrics?.outputRows ?? "—"}</dd></div>
                <div><dt>Datas nos limites do lote</dt><dd>{run.metrics?.fromDay ?? run.from_day ?? "—"} a {run.metrics?.toDay ?? run.to_day ?? "—"}</dd></div>
                <div><dt>Reconciliação</dt><dd>{run.metrics?.reconciliation === "passed" ? "Aprovada"
                  : run.metrics?.reconciliation === "unchanged" ? "Sem alterações" : "—"}</dd></div>
                {run.failure && <div><dt>Falha</dt><dd>{run.failure}</dd></div>}
              </dl>
            </details>
          ))}
        </div>
      )}
    </section>
  );
}

function Catalog({ data }: { data: StudioStatus }) {
  const published = timestamp(data.publishedAt);
  return (
    <section className={shared.panel} aria-labelledby="data-catalog">
      <h2 id="data-catalog">Catálogo e linhagem</h2>
      <Lineage status={{ publishedAt: data.publishedAt, pendingDays: data.pendingDays }} />
      <div className={styles.catalog}>
        {lineage.map(node => (
          <details key={node.id}>
            <summary>{node.label} <span>{node.layer}</span></summary>
            <p>{node.grain}. {node.description}</p>
            <p>{node.measures}. {node.refresh}.</p>
            {node.id === "daily" && <p>Publicação em {published}. {data.publishedRows} linhas.</p>}
            {node.dataset && <p>Prévia e exportação em CSV ou JSON.</p>}
          </details>
        ))}
      </div>
    </section>
  );
}

function PreviewTable({ table }: { table: NamedTable }) {
  const rows = table.rows.slice(0, 20);
  if (!rows.length) return <p className={styles.note}>{table.label} · Sem linhas disponíveis.</p>;
  return (
    <details open className={styles.previewTable}>
      <summary>{table.label} · {rows.length} de {table.rows.length} linhas</summary>
      <div className={shared.tableWrap} tabIndex={0} role="region" aria-label={table.label}>
        <table>
          <thead><tr>{table.columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody>{rows.map((row, index) => (
            <tr key={index}>{row.map((cell, column) => <td key={column}>{cell ?? "—"}</td>)}</tr>
          ))}</tbody>
        </table>
      </div>
    </details>
  );
}

function Preview({ artifact }: { artifact: Artifact }) {
  const { metadata, summary, tables } = artifact;
  const label = datasetTarget(metadata.target) ? datasets[metadata.target].label : templates[metadata.target].label;
  const messages: Record<string, string> = {
    empty: "Sem eventos elegíveis no período.",
    suppressed: "Os resultados foram suprimidos para proteger grupos pequenos.",
    limited: "A proteção de grupos pequenos limitou a cobertura espacial.",
  };
  return (
    <div className={styles.result}>
      <h3>{label} · {metadata.from} a {metadata.to}</h3>
      {messages[artifact.status] && <p role="status">{messages[artifact.status]}</p>}
      <p>Origem {metadata.snapshot === "published" ? "publicada" : "consultada no momento"} · Observada em {timestamp(metadata.observedAt)}</p>
      <dl className={styles.stats}>
        {Object.entries(summary).filter(([key]) => !key.endsWith("_state")).map(([key, value]) => (
          <div key={key}><dt>{metrics[key] ?? key}</dt>
            <dd>{typeof value === "number" && (key.includes("rate") || key === "closed_funnel_conversion")
              ? value.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })
              : value ?? (summary[`${key}_state`] === "suppressed" ? "Protegido" : "—")}</dd>
          </div>
        ))}
      </dl>
      {tables.map(table => <PreviewTable key={table.id} table={table} />)}
      <details className={styles.previewTable}>
        <summary>Metadados da geração</summary>
        <dl className={styles.stats}>
          <div><dt>Geração</dt><dd>{timestamp(metadata.generatedAt)}</dd></div>
          <div><dt>Última publicação global</dt><dd>{timestamp(metadata.publishedAt)}</dd></div>
          <div><dt>Checkpoint global</dt><dd className={styles.code}>{metadata.publicationCheckpoint ?? "—"}</dd></div>
          <div><dt>Último recebimento global</dt><dd>{timestamp(metadata.latestReceipt)}</dd></div>
          <div><dt>Versões de esquema e métrica</dt><dd>{metadata.schemaVersion} / {metadata.metricVersion}</dd></div>
          <div><dt>SHA-256 do conteúdo</dt><dd className={styles.code}>{metadata.contentSha256}</dd></div>
        </dl>
        <p className={styles.note}>O download gera uma nova observação. O hash permite comparar o conteúdo das duas gerações.</p>
      </details>
    </div>
  );
}

export default async function DataStudioPage({ searchParams }: { searchParams: Promise<ReportSearchParams> }) {
  const input = await searchParams;
  const now = new Date();
  const dates = recentDates(7, now);
  const params = readStudioParams(input, now);
  const defaults = params ?? readStudioParams({ modelo: "daily", de: dates.from, ate: dates.to }, now)!;
  const status = await getStudioStatus().catch(() => ({ status: "unavailable" as const }));
  if (status.status !== "ready") return (
    <div className={shared.placeholder}>
      <h1>Data Studio</h1>
      {status.status === "unavailable" ? <p role="alert">O Data Studio está indisponível. Tente novamente.</p>
        : <><p>Acesso restrito ao organizador.</p><Link href="/#presenca" prefetch={false}>Ir ao convite</Link></>}
    </div>
  );
  const result = params ? await previewArtifact(status.actor, params).catch(() => ({ status: "unavailable" as const })) : null;
  if (result?.status === "forbidden") return <p role="alert">Acesso restrito ao organizador.</p>;
  return (
    <>
      <header className={shared.intro}>
        <div><h1>Data Studio</h1><p>Publicações, conjuntos de dados, exportações e relatórios.</p></div>
        <Link className={shared.inlineLink} href="/admin/analytics" prefetch={false}>Análise do convite</Link>
      </header>
      <div className={styles.page}>
        <Overview data={status.data} />
        <nav aria-label="Navegação do Data Studio" className={styles.navigation}>
          <a href="#exportacoes">Exportações e relatórios</a><a href="#linhagem">Catálogo e linhagem</a><a href="#execucoes">Execuções</a>
        </nav>
        <section id="exportacoes" className={shared.panel} aria-labelledby="data-export">
          <h2 id="data-export">Exportações e relatórios</h2>
          <StudioControls defaults={defaults} today={dates.to} />
          {Object.keys(input).length > 0 && !params && <p role="alert">Confira o período e os filtros válidos para este modelo.</p>}
          {result?.status === "pending" && <p role="status">Ainda há dias sem publicação atual no período. Escolha outro recorte ou aguarde o pipeline.</p>}
          {result?.status === "too-large" && <p role="alert">O período excedeu o limite de eventos. Escolha menos dias.</p>}
          {result?.status === "unavailable" && <p role="alert">Dados indisponíveis para este modelo. Tente novamente.</p>}
          {result?.status === "ready" && <Preview artifact={result.artifact} />}
        </section>
        {result?.status === "ready" && result.chart && <TimeSeries data={result.chart} />}
        <div id="linhagem"><Catalog data={status.data} /></div>
        <div id="execucoes"><History runs={status.data.runs} /></div>
      </div>
    </>
  );
}
