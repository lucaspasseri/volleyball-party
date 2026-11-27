import styles from "../report.module.css";

export default function SpatialLoading() {
  return (
    <div className={styles.placeholder} role="status">
      <h1>Análise espacial da praia</h1>
      <p>Carregando interações com as figurinhas…</p>
    </div>
  );
}
