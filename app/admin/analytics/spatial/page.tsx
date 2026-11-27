import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Clock3 } from "lucide-react";
import { SpatialDashboard } from "@/components/analytics/spatial/dashboard";
import { SpatialFiltersForm } from "@/components/analytics/spatial/filters";
import type { ReportSearchParams } from "@/lib/analytics/reporting/filters";
import { readSpatialFilters } from "@/lib/analytics/spatial/filters";
import { getSpatialReport } from "@/lib/analytics/spatial/server";
import styles from "../report.module.css";

export const metadata: Metadata = {
  title: "Análise espacial da praia — Vôlei do Pesca",
  description: "Interações com as figurinhas no cenário de Copacabana.",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function SpatialPage({ searchParams }: { searchParams: Promise<ReportSearchParams> }) {
  const params = readSpatialFilters(await searchParams);
  let result;
  try {
    result = await getSpatialReport(params.filters);
  } catch (error) {
    console.error("Falha ao carregar a análise espacial.", error instanceof Error ? error.name : undefined);
    return (
      <div className={styles.placeholder}>
        <h1>Análise espacial da praia</h1>
        <p role="alert">O relatório está indisponível. Atualize a página para tentar novamente.</p>
      </div>
    );
  }

  if (result.status !== "ready") {
    return (
      <div className={styles.placeholder}>
        <h1>Análise espacial da praia</h1>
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
      <Link className={styles.inlineLink} href="/admin/analytics" prefetch={false}>
        <ArrowLeft aria-hidden="true" size={15} /> Análise do convite
      </Link>
      <span aria-hidden="true"> · </span>
      <Link className={styles.inlineLink} href="/admin/analytics/behavioral" prefetch={false}>Comportamento no convite</Link>
      <div className={styles.intro}>
        <div>
          <h1>Análise espacial da praia</h1>
          <p>Explore onde as figurinhas foram colocadas e como mudaram de lugar.</p>
        </div>
        <span className={styles.zone}><Clock3 aria-hidden="true" size={15} /> Horário de São Paulo</span>
      </div>
      <SpatialFiltersForm key={JSON.stringify(params.fields)} fields={params.fields}
        zones={result.report?.zones ?? []} error={params.error} />
      {result.report && params.filters && <SpatialDashboard report={result.report} filters={params.filters} />}
    </>
  );
}
