import { number } from "@/lib/analytics/reporting/presentation";
import styles from "@/app/admin/analytics/report.module.css";

export function BarList({ rows, maximum, empty }: {
  rows: { label: string; value: number; formatted?: string }[];
  maximum?: number;
  empty?: string;
}) {
  if (rows.length === 0) return <p className={styles.note}>{empty ?? "Sem registros no período."}</p>;
  const scale = maximum ?? Math.max(...rows.map(({ value }) => value));
  return (
    <ol className={styles.barList}>
      {rows.map(({ label, value, formatted }) => (
        <li key={label}>
          <div><span>{label}</span><strong>{formatted ?? number(value)}</strong></div>
          <span aria-hidden="true" className={styles.barTrack}>
            <span style={{ width: `${scale ? (value / scale) * 100 : 0}%` }} />
          </span>
        </li>
      ))}
    </ol>
  );
}
