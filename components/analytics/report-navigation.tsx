import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import styles from "@/app/admin/analytics/report.module.css";

type Item = { label: string; href?: string; back?: boolean };

export function ReportNavigation({ items, separated = false }: { items: Item[]; separated?: boolean }) {
  return (
    <nav aria-label="Relatórios do convite" className={styles.reportNavigation}>
      <ul className={separated ? styles.reportNavigationSeparated : undefined}>
        {items.map(({ label, href, back }, index) => (
          <li key={label}>
            {separated && index > 0 && <span aria-hidden="true">·</span>}
            {href ? (
              <Link className={styles.inlineLink} href={href} prefetch={false}>
                {back && <ArrowLeft aria-hidden="true" size={15} />}
                <span>{label}</span>
              </Link>
            ) : <span aria-current="page">{label}</span>}
          </li>
        ))}
      </ul>
    </nav>
  );
}
