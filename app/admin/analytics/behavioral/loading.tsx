import styles from "../report.module.css";

export default function Loading() {
  return <div className={styles.placeholder} role="status">
    <h1>Comportamento no convite</h1><p>Carregando métricas de engajamento…</p>
  </div>;
}
