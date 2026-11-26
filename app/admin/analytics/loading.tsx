import styles from "./report.module.css";

export default function AnalyticsLoading() {
  return (
    <div className={styles.placeholder} role="status">
      <h1>Análise do convite</h1>
      <p>Carregando o relatório…</p>
    </div>
  );
}
