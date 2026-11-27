"use client";

import { useState } from "react";
import type { BehavioralReport } from "@/lib/analytics/behavioral/report";
import { sectionLabels } from "@/lib/analytics/reporting/filters";
import { display } from "./metric";
import shared from "@/app/admin/analytics/report.module.css";
import styles from "@/app/admin/analytics/behavioral/behavioral.module.css";

export function SectionEngagement({ sections }: { sections: BehavioralReport["sections"] }) {
  const [selected, setSelected] = useState<string>();
  return (
    <section id="secoes" className={shared.panel} aria-labelledby="section-heading">
      <header className={shared.panelHeader}>
        <div><h2 id="section-heading">Engajamento por seção</h2><p>O alcance usa navegadores observados. Os tempos usam sessões com amostras por seção.</p></div>
      </header>
      <div className={styles.sectionBars}>
        {sections.map(row => <button type="button" key={row.section}
          aria-pressed={selected === row.section}
          onClick={() => setSelected(previous => previous === row.section ? undefined : row.section)}>
          <span>{sectionLabels[row.section]}</span>
          <span className={styles.track} aria-hidden="true"><span style={{ width: row.reach.state === "ok" ? `${row.reach.value * 100}%` : "0%" }} /></span>
          <strong>{display(row.reach, "percent")}</strong>
        </button>)}
      </div>
      <div className={shared.tableWrap} tabIndex={0} role="region" aria-label="Métricas por seção">
        <table className={styles.sectionTable}>
          <thead><tr>
            <th scope="col">Seção</th><th scope="col">Navegadores</th><th scope="col">Sessões que viram</th><th scope="col">Tempo total</th>
            <th scope="col">Média</th><th scope="col">Mediana</th><th scope="col">Sessões cronometradas</th>
            <th scope="col">Revisitas</th><th scope="col">Sessões com revisita</th><th scope="col">Interações</th>
          </tr></thead>
          <tbody>{sections.map(row => <tr key={row.section} data-highlight={selected === row.section || undefined}>
            <th scope="row">{sectionLabels[row.section]}</th><td>{display(row.viewers)}</td><td>{display(row.sessions)}</td>
            <td>{display(row.time, "duration")}</td><td>{display(row.active.mean, "duration")}</td>
            <td>{display(row.active.median, "duration")}</td><td>{display(row.measured)}</td><td>{display(row.revisits)}</td>
            <td>{display(row.revisiting, "percent")}</td><td>{display(row.interactions)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}
