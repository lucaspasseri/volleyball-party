import { SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { behavioralPath, funnelHours, journeyDepths } from "@/lib/analytics/behavioral/config";
import { segmentLabels, type BehavioralFilters } from "@/lib/analytics/behavioral/filters";
import reportStyles from "@/app/admin/analytics/report.module.css";
import styles from "@/app/admin/analytics/behavioral/behavioral.module.css";

const segments = Object.entries(segmentLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>);

export function BehavioralFiltersForm({ fields, error }: { fields: BehavioralFilters; error: string | null }) {
  return (
    <section className={reportStyles.filters} aria-labelledby="behavior-filters">
      <div className={reportStyles.filterHeading}>
        <h2 id="behavior-filters"><SlidersHorizontal size={16} aria-hidden="true" /> Filtros de comportamento</h2>
        <Link href={behavioralPath} className={reportStyles.inlineLink} prefetch={false}>Limpar filtros</Link>
      </div>
      {error && <p role="alert" className={styles.filterError}>{error}</p>}
      <form action={behavioralPath} method="get" className={styles.filters}>
        <label>De<input type="date" name="de" defaultValue={fields.from} required /></label>
        <label>Até<input type="date" name="ate" defaultValue={fields.to} required /></label>
        <label>Intervalo do gráfico<select name="intervalo" defaultValue={fields.grain}>
          <option value="day">Por dia</option><option value="hour">Por hora</option>
        </select></label>
        <label>Dispositivo<select name="dispositivo" defaultValue={fields.device}>
          <option value="all">Todos</option><option value="mobile">Celular</option><option value="desktop">Computador</option>
          <option value="tablet">Tablet</option><option value="unknown">Desconhecido</option>
        </select></label>
        <label>Tipo de visita<select name="visitante" defaultValue={fields.visitor}>
          <option value="all">Todos</option><option value="first">Primeira observada</option>
          <option value="returning">Retorno observado</option>
        </select></label>
        <label>Segmento do relatório<select name="segmento" defaultValue={fields.segment}>{segments}</select></label>
        <label>Unidade de funis e percursos<select name="unidade" defaultValue={fields.unit}>
          <option value="session">Sessões</option><option value="visitor">Navegadores</option>
        </select></label>
        <label>Janela dos funis<select name="janela" defaultValue={fields.hours}>
          {funnelHours.map(hours => <option key={hours} value={hours}>{hours} h</option>)}
        </select></label>
        <label>Etapas do percurso<select name="profundidade" defaultValue={fields.depth}>
          {journeyDepths.map(depth => <option key={depth} value={depth}>{depth} etapas</option>)}
        </select></label>
        <label>Comparar grupo A<select name="grupoA" defaultValue={fields.compareA}>{segments}</select></label>
        <label>Comparar grupo B<select name="grupoB" defaultValue={fields.compareB}>{segments}</select></label>
        <button type="submit" className={reportStyles.action}>Aplicar filtros</button>
      </form>
      <p className={reportStyles.note}>A comparação usa datas, dispositivo e tipo de visita. O segmento selecionado filtra os demais painéis.</p>
    </section>
  );
}
