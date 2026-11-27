"use client";

import { useState } from "react";
import type { FunnelReport } from "@/lib/analytics/behavioral/funnels";
import { ratio } from "@/lib/analytics/behavioral/privacy";
import { display } from "./metric";
import shared from "@/app/admin/analytics/report.module.css";
import styles from "@/app/admin/analytics/behavioral/behavioral.module.css";

export function FunnelChart({ funnels, hours, unit }: { funnels: FunnelReport[]; hours: number; unit: "session" | "visitor" }) {
  const [active, setActive] = useState("rsvp");
  const [mode, setMode] = useState<"count" | "percent">("count");
  const funnel = funnels.find(({ id }) => id === active) ?? funnels[0];
  const units = unit === "session" ? "sessões" : "navegadores";

  return (
    <section className={shared.panel} id="funis" aria-labelledby="funnel-heading">
      <header className={shared.panelHeader}>
        <div><h2 id="funnel-heading">Funis de conversão</h2><p>Etapas em sequência por {units}, com até {hours} h a partir da entrada.</p></div>
        <div className={styles.controls}>
          <label>Funil<select value={active} onChange={event => setActive(event.target.value)}>
            {funnels.map(funnel => <option value={funnel.id} key={funnel.id}>{funnel.label}</option>)}
          </select></label>
          <label>Exibir<select value={mode} onChange={event => setMode(event.target.value === "percent" ? "percent" : "count")}>
            <option value="count">Contagem</option><option value="percent">% das entradas</option>
          </select></label>
        </div>
      </header>
      {funnel.restricted ? <p className={styles.notice}>O funil de presença fica indisponível quando o segmento é definido pela resposta.</p> : (
        <>
          <div className={styles.summary}>
            <span>Entradas <strong>{display(funnel.entered)}</strong></span>
            <span>Chegaram à última etapa <strong>{display(funnel.conversion, "percent")}</strong></span>
            <span>Janela ainda aberta <strong>{display(funnel.open)}</strong></span>
          </div>
          <ol className={styles.funnel}>
            {funnel.steps.map(step => {
              const proportion = ratio(step.count, funnel.entered);
              const width = proportion.state === "ok" ? proportion.value * 100 : 0;
              return <li key={step.label}>
                <div><span>{step.label}</span><strong>{mode === "count" ? display(step.count) : display(proportion, "percent")}</strong></div>
                <div className={styles.track} aria-hidden="true"><span style={{ width: `${width}%` }} /></div>
              </li>;
            })}
          </ol>
          <div className={shared.tableWrap} tabIndex={0} role="region" aria-label="Detalhes do funil">
            <table>
              <thead><tr><th scope="col">Etapa</th><th scope="col">Alcançaram</th><th scope="col">Avanço</th><th scope="col">Sem avanço observado</th><th scope="col">Intervalo mediano</th></tr></thead>
              <tbody>{funnel.steps.map(step => <tr key={step.label}>
                <th scope="row">{step.label}</th><td>{display(step.count)}</td><td>{display(step.rate, "percent")}</td>
                <td>{display(step.dropoff)} · {display(step.dropRate, "percent")}</td><td>{display(step.time, "duration")}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <p className={shared.note}>{active === "playground" ? "Mover uma figurinha indica uso mais intenso. Colocar a figurinha já é uma ação bem-sucedida." :
            active === "rsvp" ? "Uma resposta salva inclui quem vai, quem talvez vá e quem não vai." : "A lista conta como aberta quando os detalhes carregam."} Quem ainda está na janela pode avançar depois.</p>
        </>
      )}
    </section>
  );
}
