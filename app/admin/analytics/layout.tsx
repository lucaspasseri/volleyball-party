import { ArrowUpRight, Waves } from "lucide-react";
import styles from "./report.module.css";

export default function AnalyticsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className={styles.dashboard}>
      <header className={styles.header}>
        <div className={styles.shell}>
          <a className={styles.brand} href="/">
            <span className={styles.brandIcon}><Waves aria-hidden="true" size={19} /></span>
            Vôlei do Pesca
          </a>
          <a className={styles.organizerLink} href="/organizador">
            Lista do organizador <ArrowUpRight aria-hidden="true" size={15} />
          </a>
        </div>
      </header>
      <main className={styles.shell}>{children}</main>
    </div>
  );
}
