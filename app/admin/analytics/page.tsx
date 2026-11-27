import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Clock3 } from "lucide-react";
import { readReportFilters, type ReportSearchParams } from "@/lib/analytics/reporting/filters";
import { getAnalyticsReport } from "@/lib/analytics/reporting/server";
import { Dashboard } from "@/components/analytics/dashboard";
import { ReportFiltersForm } from "@/components/analytics/report-filters";
import styles from "./report.module.css";

export const metadata: Metadata = {
  title: "Análise do convite — Vôlei do Pesca",
  description: "Painel de métricas do convite para a organização da festa.",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<ReportSearchParams> }) {
  const now = new Date();
  const params = readReportFilters(await searchParams, now);
  let result;
  try {
    result = await getAnalyticsReport(params.filters);
  } catch {
    return (
      <div className={styles.placeholder}>
        <h1>Análise do convite</h1>
        <p role="alert">O relatório está indisponível. Atualize a página para tentar novamente.</p>
      </div>
    );
  }

  if (result.status !== "ready") {
    return (
      <div className={styles.placeholder}>
        <h1>Análise do convite</h1>
        <p>Acesso restrito ao organizador.</p>
        <p>{result.status === "signed-out"
          ? "Entre com sua conta Google pelo convite."
          : "Sua conta Google está conectada. Ela precisa ser cadastrada como organizadora neste ambiente."}</p>
        <a className={styles.action} href="/#presenca">Ir ao convite</a>
      </div>
    );
  }

  return (
    <>
      <div className={styles.intro}>
        <div>
          <h1>Análise do convite</h1>
          <p>Acompanhe as visitas, as respostas de presença e as interações na praia.</p>
        </div>
        <div>
          <span className={styles.zone}><Clock3 aria-hidden="true" size={15} /> Horário de São Paulo</span>
          <br />
          <Link className={styles.inlineLink} href="/admin/analytics/behavioral" prefetch={false}>
            Comportamento no convite <ArrowRight aria-hidden="true" size={15} />
          </Link>
          <br />
          <Link className={styles.inlineLink} href="/admin/analytics/spatial" prefetch={false}>
            Análise espacial da praia <ArrowRight aria-hidden="true" size={15} />
          </Link>
          <br />
          <Link className={styles.inlineLink} href="/admin/analytics/data" prefetch={false}>
            Data Studio <ArrowRight aria-hidden="true" size={15} />
          </Link>
          <br />
          <a className={styles.inlineLink} href="/api/analytics/health">Estado das métricas</a>
        </div>
      </div>
      <ReportFiltersForm filters={params.fields} now={now} error={params.error} />
      {result.report && params.filters && <Dashboard report={result.report} filters={params.filters} />}
    </>
  );
}
