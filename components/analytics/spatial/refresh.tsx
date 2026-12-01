"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { reportZone } from "@/lib/analytics/reporting/filters";
import reportStyles from "@/app/admin/analytics/report.module.css";
import styles from "@/app/admin/analytics/spatial/spatial.module.css";

const timestamp = new Intl.DateTimeFormat("pt-BR", { timeZone: reportZone, dateStyle: "short", timeStyle: "medium" });

export function SpatialRefresh({ queriedAt }: { queriedAt?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <div className={styles.refresh}>
      <p role="status" className={reportStyles.note}>
        {pending && "Consultando novos dados… "}
        {queriedAt && <>{pending ? "Resultado anterior " : "Dados consultados em "}<time dateTime={queriedAt}>{timestamp.format(new Date(queriedAt))}</time> (São Paulo).</>}
      </p>
      <button type="button" className={reportStyles.action} aria-disabled={pending}
        onClick={() => { if (!pending) startTransition(() => router.refresh()); }}>
        <RefreshCw size={16} aria-hidden="true" /> {queriedAt ? "Atualizar dados" : "Tentar novamente"}
      </button>
    </div>
  );
}
