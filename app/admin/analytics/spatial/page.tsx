import Link from "next/link";
import type { Metadata } from "next";
import { Clock3 } from "lucide-react";
import { ReportNavigation } from "@/components/analytics/report-navigation";
import { SpatialDashboard } from "@/components/analytics/spatial/dashboard";
import { SpatialFiltersForm } from "@/components/analytics/spatial/filters";
import { SpatialRefresh } from "@/components/analytics/spatial/refresh";
import type { ReportSearchParams } from "@/lib/analytics/reporting/filters";
import { readSpatialFilters } from "@/lib/analytics/spatial/filters";
import { getSpatialReport } from "@/lib/analytics/spatial/server";
import styles from "../report.module.css";
import spatialStyles from "./spatial.module.css";

export const metadata: Metadata = {
  title: "Análise espacial da praia",
  description: "Histórico de interações registradas com as figurinhas em Copacabana.",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function SpatialPage({ searchParams }: { searchParams: Promise<ReportSearchParams> }) {
  const params = readSpatialFilters(await searchParams);
  let result;
  try {
    result = await getSpatialReport(params.filters);
  } catch {
    return (
      <div className={styles.placeholder}>
        <h1>Análise espacial da praia</h1>
        <p role="alert">O relatório está indisponível.</p>
        <SpatialRefresh />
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
        <Link className={styles.action} href="/#presenca">Ir ao convite</Link>
      </div>
    );
  }

  return (
    <>
      <ReportNavigation separated items={[
        { href: "/admin/analytics", label: "Análise do convite", back: true },
        { href: "/admin/analytics/behavioral", label: "Comportamento no convite" },
      ]} />
      <div className={styles.intro}>
        <div>
          <h1>Análise espacial da praia</h1>
          <p>Histórico de interações recebidas de visitantes que permitiram métricas. Para ver as figurinhas que estão na praia agora, abra <Link className={spatialStyles.beachLink} href="/#expectativas" prefetch={false}>a praia no convite</Link>.</p>
        </div>
        <span className={styles.zone}><Clock3 aria-hidden="true" size={15} /> Horário de São Paulo</span>
      </div>
      <SpatialFiltersForm key={JSON.stringify(params.fields)} fields={params.fields}
        zones={result.report?.zones ?? []} error={params.error} />
      {result.queriedAt && <SpatialRefresh queriedAt={result.queriedAt} />}
      {result.report && params.filters && <SpatialDashboard report={result.report} filters={params.filters} />}
    </>
  );
}
