import type { Metadata } from "next";
import Link from "next/link";
import { Clock3 } from "lucide-react";
import { BehavioralDashboard, BehavioralGlossary } from "@/components/analytics/behavioral/dashboard";
import { BehavioralFiltersForm } from "@/components/analytics/behavioral/filters";
import { minimumVisitors } from "@/lib/analytics/behavioral/config";
import { readBehavioralFilters } from "@/lib/analytics/behavioral/filters";
import { getBehavioralReport } from "@/lib/analytics/behavioral/server";
import type { ReportSearchParams } from "@/lib/analytics/reporting/filters";
import shared from "../report.module.css";
import styles from "./behavioral.module.css";

export const metadata: Metadata = {
  title: "Comportamento no convite — Vôlei do Pesca",
  description: "Engajamento, funis e percursos no convite.",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function BehavioralPage({ searchParams }: { searchParams: Promise<ReportSearchParams> }) {
  const filters = readBehavioralFilters(await searchParams);
  let result;
  try {
    result = await getBehavioralReport(filters.filters);
  } catch (error) {
    console.error("Falha ao carregar a análise de comportamento.", error instanceof Error ? error.name : undefined);
    return <div className={shared.placeholder}>
      <h1>Comportamento no convite</h1><p role="alert">O relatório está indisponível. Atualize a página para tentar novamente.</p>
    </div>;
  }
  if (result.status !== "ready") {
    return <div className={shared.placeholder}>
      <h1>Comportamento no convite</h1><p>Acesso restrito ao organizador.</p>
      <p>{result.status === "signed-out" ? "Entre com sua conta Google pelo convite."
        : "Sua conta Google está conectada. Ela precisa ser cadastrada como organizadora neste ambiente."}</p>
      <a href="/#presenca" className={shared.action}>Ir ao convite</a>
    </div>;
  }

  const { report } = result;
  return <>
    <nav className={styles.navigation} aria-label="Relatórios do convite">
      <Link href="/admin/analytics" prefetch={false}>Visão geral</Link>
      <span aria-current="page">Comportamento</span>
      <Link href="/admin/analytics/spatial" prefetch={false}>Análise espacial da praia</Link>
    </nav>
    <div className={shared.intro}>
      <div><h1>Comportamento no convite</h1><p>Engajamento e respostas observados entre navegadores que permitiram métricas.</p></div>
      <span className={shared.zone}><Clock3 size={15} aria-hidden="true" /> Horário de São Paulo</span>
    </div>
    <BehavioralFiltersForm key={JSON.stringify(filters.fields)} fields={filters.fields} error={filters.error} />
    {report?.status === "ok" && filters.filters ? <>
      <nav className={styles.onPage} aria-label="Painéis de comportamento">
        <a href="#funis">Funis</a><a href="#percursos">Percursos</a><a href="#secoes">Seções</a>
        <a href="#segmentos">Segmentos</a><a href="#tempo">Ao longo do tempo</a><a href="#definicoes">Definições</a>
      </nav>
      <BehavioralDashboard report={report} filters={filters.filters} />
    </> : <div className={shared.report}>
      {report && <section className={shared.placeholder}>
        <h2>{report.status === "suppressed" ? "Amostra protegida" : report.status === "too_large" ? "Período com muitos eventos" : "Nenhuma sessão observada"}</h2>
        <p>{report.status === "suppressed" ? `A publicação exige pelo menos ${minimumVisitors} navegadores distintos nos grupos observados.`
          : report.status === "too_large" ? "Use um intervalo menor para carregar o relatório."
          : "Nenhuma sessão elegível apareceu no histórico retido para esses filtros."}</p>
      </section>}
      <BehavioralGlossary />
    </div>}
  </>;
}
