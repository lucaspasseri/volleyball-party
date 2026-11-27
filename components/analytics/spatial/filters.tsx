"use client";

import { useState } from "react";
import Form from "next/form";
import { SlidersHorizontal } from "lucide-react";
import { stickerCollections, stickerIds } from "@/lib/stickers";
import type { SpatialReport } from "@/lib/analytics/spatial/contract";
import {
  collectionLabel, spatialEventLabels, spatialPath, spatialScenes, stickerLabel, type SpatialFilters,
} from "@/lib/analytics/spatial/filters";
import reportStyles from "@/app/admin/analytics/report.module.css";
import styles from "@/app/admin/analytics/spatial/spatial.module.css";

export function SpatialFiltersForm({ fields, zones, error }: {
  fields: SpatialFilters;
  zones: SpatialReport["zones"];
  error: string | null;
}) {
  const [collection, setCollection] = useState(fields.collection ?? "");
  const [sticker, setSticker] = useState(fields.sticker ?? "");
  const choices = collection === "personalized"
    ? ["personalized"] as const
    : collection ? stickerCollections.find(({ id }) => collection === id)?.ids ?? [] : [...stickerIds, "personalized"] as const;
  const choicesSorted = [...choices].sort((a, b) => stickerLabel(a).localeCompare(stickerLabel(b), "pt-BR"));

  return (
    <section className={reportStyles.filters} aria-labelledby="spatial-filters">
      <div className={reportStyles.filterHeading}>
        <h2 id="spatial-filters"><SlidersHorizontal aria-hidden="true" size={17} /> Filtros da praia</h2>
        <a className={reportStyles.inlineLink} href={spatialPath}>Limpar filtros</a>
      </div>
      <Form action={spatialPath} prefetch={false} className={`${reportStyles.filterForm} ${styles.filters}`}>
        <label>De<input type="date" name="de" defaultValue={fields.from} required /></label>
        <label>Até<input type="date" name="ate" defaultValue={fields.to} required /></label>
        <label>Interação
          <select name="interacao" defaultValue={fields.event ?? ""}>
            <option value="">Todas</option>
            {Object.entries(spatialEventLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label>Coleção
          <select name="colecao" value={collection} onChange={(event) => {
            const id = event.target.value;
            const matches = id === "personalized" ? sticker === id
              : !id || stickerCollections.some((item) => item.id === id && item.ids.some((value) => value === sticker));
            setCollection(id);
            if (!matches) setSticker("");
          }}>
            <option value="">Todas</option>
            {[...stickerCollections.map(({ id }) => id), "personalized" as const].map((id) => (
              <option key={id} value={id}>{collectionLabel(id)}</option>
            ))}
          </select>
        </label>
        <label>Figurinha
          <select name="figurinha" value={choices.some((id) => id === sticker) ? sticker : ""}
            onChange={(event) => setSticker(event.target.value)}>
            <option value="">Todas</option>
            {choicesSorted.map((id) => <option key={id} value={id}>{stickerLabel(id)}</option>)}
          </select>
        </label>
        <label>Zona de destino
          <select name="zona" defaultValue={fields.zone ?? ""}>
            <option value="">Todas</option>
            {zones.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            {fields.zone && !zones.length && <option value={fields.zone}>{fields.zone}</option>}
          </select>
        </label>
        <label>Cenário
          <select name="cena" defaultValue={fields.scene}>
            {Object.values(spatialScenes).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <button className={reportStyles.action} type="submit">Aplicar filtros</button>
      </Form>
      {error && <p className={reportStyles.warning} role="alert">{error}</p>}
    </section>
  );
}
