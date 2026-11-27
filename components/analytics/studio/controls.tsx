"use client";

import { useState, type SubmitEvent } from "react";
import { sectionLabels } from "@/lib/analytics/reporting/filters";
import { spatialScenes } from "@/lib/analytics/spatial/filters";
import { datasets, exportPath, studioPath, templates } from "@/lib/analytics/studio/catalog";
import { datasetTarget, type StudioParams, type StudioTarget } from "@/lib/analytics/studio/contract";
import styles from "@/app/admin/analytics/data/studio.module.css";
import shared from "@/app/admin/analytics/report.module.css";

const downloadErrors: Record<number, string> = {
  400: "Confira o período e os filtros válidos para este modelo.",
  401: "Sua sessão expirou. Entre novamente pelo convite.",
  403: "Acesso restrito ao organizador.",
  409: "A publicação ainda está pendente para as datas selecionadas.",
  422: "O resultado excedeu o limite de exportação. Escolha menos dias.",
};

export function StudioControls({ defaults, today }: { defaults: StudioParams; today: string }) {
  const [target, select] = useState<StudioTarget>(defaults.target);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dataset = datasetTarget(target);
  const model = dataset ? datasets[target] : templates[target];
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    const button = event.nativeEvent.submitter;
    if (!(button instanceof HTMLButtonElement) || button.name !== "formato") return;
    event.preventDefault();
    const query = new URLSearchParams();
    for (const [name, value] of new FormData(event.currentTarget, button)) {
      if (typeof value === "string") query.set(name, value);
    }
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`${exportPath}?${query}`);
      if (!response.ok) {
        setError(downloadErrors[response.status] ?? "A exportação está indisponível. Tente novamente.");
        return;
      }
      const objectUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? target;
      link.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
    } catch {
      setError("A exportação está indisponível. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form action={studioPath} className={styles.form} onSubmit={submit}>
      <div className={styles.formFields}>
        <label>Modelo
          <select name="modelo" value={target} onChange={event => select(event.target.value as StudioTarget)}>
            <optgroup label="Conjuntos exportáveis">
              {Object.entries(datasets).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
            </optgroup>
            <optgroup label="Relatórios">
              {Object.entries(templates).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
            </optgroup>
          </select>
        </label>
        <label>Data inicial<input name="de" type="date" defaultValue={defaults.from} max={today} required /></label>
        <label>Data final<input name="ate" type="date" defaultValue={defaults.to} max={today} required /></label>
        {(target === "sections" || target === "engagement") && <label>Seção visitada
          <select name="secao" defaultValue={defaults.section ?? ""}>
            <option value="">Todas</option>
            {Object.entries(sectionLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>}
        {(target === "funnel" || target === "conversion") && <label>Unidade do funil
          <select name="unidade" defaultValue={defaults.unit}>
            <option value="session">Sessão</option><option value="visitor">Visitante</option>
          </select>
        </label>}
        {(target === "cells" || target === "spatial") && <label>Cena
          <select name="cena" defaultValue={defaults.scene}>
            {Object.entries(spatialScenes).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
          </select>
        </label>}
        {target === "cells" && <label>Camada
          <select name="camada" defaultValue={defaults.layer ?? ""}>
            <option value="">Todas</option><option value="sticker_placed">Colocações</option>
            <option value="sticker_repositioned">Reposicionamentos</option><option value="latest">Última posição</option>
          </select>
        </label>}
      </div>
      <p>Até {model.maxDays} dias corridos. Horário de São Paulo.{dataset && ` ${datasets[target].grain}.`}</p>
      <div className={styles.actions}>
        <button className={shared.action} type="submit">{dataset ? "Ver prévia" : "Gerar relatório"}</button>
        {dataset && <button type="submit" formAction={exportPath} disabled={busy} name="formato" value="csv">Baixar CSV</button>}
        <button type="submit" formAction={exportPath} disabled={busy} name="formato" value="json">Baixar JSON</button>
      </div>
      {busy && <p role="status">Preparando arquivo…</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
