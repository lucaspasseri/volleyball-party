import Link from "next/link";
import { ArrowUpRight, Waves } from "lucide-react";
import { getActiveEvent } from "@/lib/event-server";
import styles from "./report.module.css";

export default async function AnalyticsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const event = await getActiveEvent().catch(() => null);
  return (
    <div className={styles.dashboard}>
      <header className={styles.header}>
        <div className={styles.shell}>
          <Link className={styles.brand} href="/">
            <span className={styles.brandIcon}><Waves aria-hidden="true" size={19} /></span>
            {event?.name ?? "Convite"}
          </Link>
          <Link className={styles.organizerLink} href="/organizador">
            Lista do organizador <ArrowUpRight aria-hidden="true" size={15} />
          </Link>
        </div>
      </header>
      <main className={styles.shell}>{children}</main>
    </div>
  );
}
