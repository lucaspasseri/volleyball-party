import Link from "next/link";
import { Activity, ArrowUpRight, CircleCheck, Clock3, Compass, Pointer, Users } from "lucide-react";
import { behavioralHref, periodForBucket, segmentLabels, type BehavioralFilters } from "@/lib/analytics/behavioral/filters";
import { engagement, minimumVisitors } from "@/lib/analytics/behavioral/config";
import { stageLabels } from "@/lib/analytics/behavioral/journeys";
import type { BehavioralReport } from "@/lib/analytics/behavioral/report";
import { reportZone, sectionLabels } from "@/lib/analytics/reporting/filters";
import { TimeSeries } from "../time-series";
import { FunnelChart } from "./funnels";
import { display, percent } from "./metric";
import { Sankey } from "./sankey";
import { SectionEngagement } from "./sections";
import { SyntheticTimeline } from "./timeline";
import shared from "@/app/admin/analytics/report.module.css";
import styles from "@/app/admin/analytics/behavioral/behavioral.module.css";

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  timeZone: reportZone, dateStyle: "medium", timeStyle: "short",
});
const dateOnly = new Intl.DateTimeFormat("pt-BR", { timeZone: reportZone, dateStyle: "medium" });
const hourWithOffset = new Intl.DateTimeFormat("pt-BR", {
  timeZone: reportZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset",
});

function Overview({ report }: { report: BehavioralReport }) {
  const { overview, sections, journeys } = report;
  const feature = sections.filter(row => row.time.state === "ok" && row.time.value > 0)
    .sort((a, b) => (b.time.state === "ok" ? b.time.value : 0) - (a.time.state === "ok" ? a.time.value : 0))[0];
  const path = journeys.paths.find(path => path.stages[0] !== "other");
  const cards = [
    { title: "Sessões observadas", main: display(overview.sessions), detail: `${display(overview.expired)} expiradas · ${display(overview.ongoing)} em aberto`, Icon: Compass },
    { title: "Sessões engajadas", main: display(overview.engaged), detail: `${display(overview.engagementRate, "percent")} das sessões`, Icon: Activity },
    { title: "Tempo ativo médio", main: display(overview.active.mean, "duration"), detail: `Mediana ${display(overview.active.median, "duration")} · ${display(overview.sampled)} sessões com amostra`, Icon: Clock3 },
    { title: "Sessões com resposta salva", main: display(overview.converted), detail: `${display(overview.conversionRate, "percent")} de sessões com atividade no convite`, Icon: CircleCheck },
    { title: "Navegadores observados", main: display(overview.visitors), detail: `${display(overview.returningRate, "percent")} com retorno observado`, Icon: Users },
    { title: "Interações por sessão", main: display(overview.interactions), detail: `${display(overview.sections)} seções vistas em média`, Icon: Pointer },
  ];
  return <>
    <div className={shared.kpis}>{cards.map(({ title, main, detail, Icon }) => <div key={title}>
      <dl><dt><span className={shared.metricIcon}><Icon aria-hidden="true" size={15} /></span>{title}</dt>
        <dd>{main}</dd><dd className={shared.metricDetail}>{detail}</dd></dl>
    </div>)}</div>
    <section className={shared.panel} aria-labelledby="session-heading">
      <header className={shared.panelHeader}><h2 id="session-heading">Sessões e participação</h2></header>
      <dl className={styles.stats}>
        {[
          ["Duração decorrida média", display(overview.elapsed.mean, "duration")],
          ["Duração decorrida mediana", display(overview.elapsed.median, "duration")],
          ["Sessões com atividade de presença", display(overview.rsvp)],
          ["Sessões com uso das figurinhas", display(overview.playground)],
          ["Sessões com atividade na lista", display(overview.list)],
          ["Respostas que confirmaram presença", `${display(overview.attending)} · ${display(overview.attendanceObserved)} respostas com informação`],
          ["Maior tempo ativo publicado", feature ? sectionLabels[feature.section] : "Sem dados publicados"],
          ["Percurso publicado mais frequente", path ? path.stages.map(stage => stageLabels[stage]).join(" → ") : "Sem percurso publicado"],
        ].map(([label, metric]) => <div key={label}><dt>{label}</dt><dd>{metric}</dd></div>)}
      </dl>
    </section>
  </>;
}

function Journeys({ report, filters }: { report: BehavioralReport["journeys"]; filters: BehavioralFilters }) {
  const unit = filters.unit === "session" ? "sessões" : "navegadores";
  return <section className={shared.panel} id="percursos" aria-labelledby="journey-heading">
    <header className={shared.panelHeader}>
      <div><h2 id="journey-heading">Percursos pelo convite</h2>
        <p>{display(report.measured)} {unit} com etapas observadas · até {report.depth} etapas por percurso.</p></div>
      <span className={styles.chip}>Retorno a uma etapa {display(report.returns, "percent")}</span>
    </header>
    <Sankey report={report} unit={filters.unit} />
    <div className={styles.journeyDetails}>
      <div>
        <h3>Percursos mais frequentes</h3>
        <div className={shared.tableWrap} tabIndex={0} role="region" aria-label="Ranking de percursos">
          <table>
            <thead><tr><th scope="col">Percurso observado</th><th scope="col">Participação</th><th scope="col">Com resposta</th><th scope="col">Sem resposta salva</th></tr></thead>
            <tbody>{report.paths.map(path => <tr key={path.stages.join("/")}>
              <th scope="row">{path.stages.map(stage => stageLabels[stage]).join(" → ")}</th>
              <td>{path.count} · {percent.format(path.share)}</td><td>{display(path.converted)}</td><td>{display(path.noConversion)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {!report.paths.length && <p className={shared.note}>Sem percursos publicados.</p>}
      </div>
      <div>
        <h3>Entradas e últimas etapas</h3>
        <div className={shared.tableWrap} tabIndex={0} role="region" aria-label="Estágios de entrada e saída">
          <table>
            <thead><tr><th scope="col">Etapa</th><th scope="col">Entrada</th><th scope="col">Última</th><th scope="col">Ao expirar</th></tr></thead>
            <tbody>{report.entries.map(({ stage, count }) => <tr key={stage}>
              <th scope="row">{stageLabels[stage]}</th><td>{display(count)}</td>
              <td>{display(report.last.find(row => row.stage === stage)!.count)}</td>
              <td>{display(report.exits.find(row => row.stage === stage)!.count)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </div>
    </div>
    <details className={shared.details}><summary>Distribuição por número de etapas</summary>
      <dl className={styles.stats}>{report.length.map(({ length, count }) =>
        <div key={length}><dt>{length === 6 ? "6 ou mais" : length}</dt><dd>{display(count)}</dd></div>)}</dl>
    </details>
    <p className={shared.note}>Cada faixa soma percursos publicados, e faixas sucessivas podem pertencer a percursos diferentes. Percursos raros são agrupados. Para navegadores usamos a primeira sessão com percurso no recorte. A saída usa a última etapa da sessão expirada.</p>
    {process.env.NODE_ENV === "development" && <SyntheticTimeline />}
  </section>;
}

function Segments({ report, filters }: { report: BehavioralReport["segments"]; filters: BehavioralFilters }) {
  const complete = report.some(group => group.data?.after);
  const measurements = [
    ["Sessões", "sessions", "number"], ["Navegadores", "visitors", "number"], ["Tempo ativo médio", "active", "duration"],
    ["Seções vistas por sessão", "sections", "number"], ["Interações por sessão", "interactions", "number"],
    ["Participação nas figurinhas", "playground", "percent"], ["Navegadores com retorno", "returningRate", "percent"],
    ["Taxa de respostas salvas", "conversionRate", "percent"], ["Sessões com resposta salva", "converted", "number"],
  ] as const;
  return <section className={shared.panel} id="segmentos" aria-labelledby="segment-heading">
    <header className={shared.panelHeader}><div><h2 id="segment-heading">Comparação de segmentos</h2>
      <p>Atividade até o primeiro salvamento da resposta, quando observado. As diferenças são descritivas. Os grupos podem se sobrepor.</p></div></header>
    <div className={shared.tableWrap} tabIndex={0} role="region" aria-label="Comparação lado a lado">
      <table className={styles.segmentTable}>
        <thead><tr><th scope="col">Métrica</th>{report.map((group, index) => <th key={index} scope="col">
          <Link className={shared.inlineLink} href={behavioralHref({ ...filters, segment: group.segment })} prefetch={false}>
            {segmentLabels[group.segment]} <ArrowUpRight size={13} aria-hidden="true" /></Link>
        </th>)}</tr></thead>
        <tbody>{measurements.map(([label, key, kind]) => <tr key={key}>
          <th scope="row">{label}</th>{report.map(({ data }, index) => <td key={index}>
            {data ? display(data[key], kind) : "Protegido"}
            {data && kind === "percent" && data[key].state === "ok" &&
              <div className={styles.track} aria-hidden="true"><span style={{ width: `${data[key].value * 100}%` }} /></div>}
          </td>)}
        </tr>)}
        {complete && (["active", "sections", "interactions"] as const).map((key, index) => <tr key={key}>
          <th scope="row">{["Tempo ativo", "Seções vistas", "Interações"][index]} após a resposta</th>
          {report.map(({ data }, i) => <td key={i}>{data?.after ? display(data.after[key], key === "active" ? "duration" : "number")
            : data ? "Não se aplica" : "Protegido"}</td>)}
        </tr>)}
        </tbody>
      </table>
    </div>
    <p className={shared.note}>Use o nome de um grupo para aplicar o segmento aos funis e percursos. Taxas de resposta exigem um segmento definido por outros comportamentos.</p>
  </section>;
}

function Temporal({ report, filters }: { report: BehavioralReport["temporal"]; filters: BehavioralFilters }) {
  const hour = filters.grain === "hour";
  const format = hour ? hourWithOffset : dateOnly;
  const rows = [
    ["sessions", "Sessões iniciadas"], ["engaged", "Sessões engajadas"], ["converted", "Respostas salvas"],
    ["playground", "Interações com figurinhas"], ["active", "Tempo ativo médio (s)"],
  ] as const;
  const data = {
    buckets: report.map(bucket => ({ short: format.format(bucket.at), full: format.format(bucket.at) })),
    series: rows.map(([id, label]) => ({ id, label, values: report.map(bucket => {
      const metric = bucket[id];
      return metric.state === "ok" ? id === "active" ? Math.round(metric.value / 1000) : metric.value : null;
    }) })),
  };
  return <div id="tempo" className={styles.temporal}>
    <TimeSeries data={data} description="Sessões e tempo ativo na data de início. Respostas salvas e uso das figurinhas no horário da ação." />
    <details className={`${shared.panel} ${styles.intervalTable}`}>
      <summary>Explorar intervalos e estados de cobertura</summary>
      <div className={shared.tableWrap} tabIndex={0} role="region" aria-label="Intervalos com estado dos dados">
        <table>
          <thead><tr><th scope="col">Intervalo</th>{rows.map(([id, label]) => <th key={id} scope="col">{label}</th>)}</tr></thead>
          <tbody>{report.map(bucket => <tr key={bucket.at}>
            <th scope="row">{bucket.sessions.state === "ok" && bucket.sessions.value > 0
              ? <Link className={shared.inlineLink} href={behavioralHref({ ...filters, ...periodForBucket(bucket.at, filters.grain) })} prefetch={false}>
                {format.format(bucket.at)} <ArrowUpRight aria-hidden="true" size={13} /></Link>
              : format.format(bucket.at)}</th>
            {rows.map(([id]) => <td key={id}>{display(bucket[id], id === "active" ? "duration" : "number")}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <p className={shared.note}>Os links selecionam o dia do intervalo no relatório.</p>
    </details>
  </div>;
}

const qualityLabels = {
  attributed: "Sessões com amostras por seção", classifiedDevice: "Sessões com classificação de dispositivo",
  attendanceKnown: "Sessões com informação de presença", afterExpiry: "Sessões com eventos após a expiração estimada",
  delayed: "Sessões com chegada após 5 minutos", clockSkew: "Sessões com relógio mais de 1 minuto adiantado",
  noEarlierSubmit: "Sessões com resposta salva sem envio anterior observado",
} satisfies Record<keyof BehavioralReport["diagnostics"], string>;

export function BehavioralGlossary() {
  return <details className={shared.panel} id="definicoes">
    <summary>Definições das métricas</summary>
    <dl className={styles.glossary}>
      <div><dt>Sessões e navegadores</dt><dd>O período seleciona sessões pelo primeiro evento retido em São Paulo. O tempo decorrido é a diferença entre o primeiro e o último evento elegível. Um navegador em retorno tem outra sessão anterior no histórico retido.</dd></div>
      <div><dt>Tempo ativo</dt><dd>A média e a mediana usam sessões com amostras de atividade em primeiro plano. Em cada instante, no máximo uma seção recebe tempo. Visibilidade e atividade estimam atenção.</dd></div>
      <div><dt>Engajamento</dt><dd>Uma sessão conta como engajada ao atingir {engagement.activeMs / 1000} s ativos, {engagement.interactions} interações ou {engagement.sections} seções vistas. O nível alto começa com {engagement.highActiveMs / 1000} s, {engagement.highInteractions} interações ou {engagement.highSections} seções.</dd></div>
      <div><dt>Alcance e revisitas</dt><dd>Alcance divide navegadores que viram a seção por navegadores observados. Revisita exige voltar à zona visível depois de sair por tempo suficiente. As médias por seção usam sessões que a viram e têm amostras compatíveis.</dd></div>
      <div><dt>Conversão e etapas</dt><dd>A taxa de resposta divide sessões com salvamento confirmado por sessões observadas. Nos funis, a taxa final divide quem chegou à última etapa por quem entrou no período. O avanço usa a etapa anterior como base. Na unidade navegador, a sequência pode continuar em outra sessão do mesmo navegador.</dd></div>
      <div><dt>Expiração e cobertura</dt><dd>Uma sessão aparece em aberto enquanto o limite de inatividade ainda permite novas ações. Atrasos, retenção e perda de consentimento alteram o histórico observado. Tempo por seção, revisitas, dispositivo e presença confirmada dependem da instrumentação mais recente.</dd></div>
      <div><dt>Protegido, sem cobertura e zero</dt><dd>Protegido cobre grupos pequenos e combinações que poderiam revelá-los. A publicação exige no mínimo {minimumVisitors} navegadores distintos em cada grupo observado relevante. Sem cobertura indica que a instrumentação necessária não aparece nas sessões elegíveis. Sem dados indica falta de amostra. Zero indica nenhuma ocorrência observada no conjunto elegível.</dd></div>
    </dl>
  </details>;
}

export function BehavioralDashboard({ report, filters }: { report: BehavioralReport; filters: BehavioralFilters }) {
  return <div className={shared.report}>
    <Overview report={report} />
    <FunnelChart funnels={report.funnels} hours={filters.hours} unit={filters.unit} />
    <Journeys report={report.journeys} filters={filters} />
    <SectionEngagement sections={report.sections} />
    <Segments report={report.segments} filters={filters} />
    <Temporal report={report.temporal} filters={filters} />
    <section className={shared.panel} aria-labelledby="quality-heading">
      <header className={shared.panelHeader}><div><h2 id="quality-heading">Qualidade dos dados</h2>
        <p>Observação até {dateTime.format(report.cutoff)}. Atrasos de envio podem atualizar sessões e funis.</p></div></header>
      <dl className={styles.stats}>{Object.entries(report.diagnostics).map(([key, metric]) => <div key={key}>
        <dt>{qualityLabels[key as keyof typeof qualityLabels]}</dt><dd>{display(metric)}</dd>
      </div>)}</dl>
      <p className={shared.note}>Os totais operacionais incluem respostas sem consentimento de analytics. Consulte a visão geral para acompanhar esse total.</p>
    </section>
    <BehavioralGlossary />
  </div>;
}
