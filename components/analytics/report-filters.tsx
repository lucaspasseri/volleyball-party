import Form from "next/form";
import { CalendarDays, ListFilter } from "lucide-react";
import { recentDates, reportHref, sectionLabels, type ReportFilters } from "@/lib/analytics/reporting/filters";
import styles from "@/app/admin/analytics/report.module.css";

export function ReportFiltersForm({ filters, now, error }: { filters: ReportFilters; now: Date; error: string | null }) {
  const { from, to, grain, section } = filters;
  return (
    <section className={styles.filters} aria-label="Filtros do relatório">
      <div className={styles.filterHeading}>
        <h2><CalendarDays aria-hidden="true" size={17} /> Período do relatório</h2>
        <div className={styles.presets}>
          {[7, 30].map((days) => {
            const dates = recentDates(days, now);
            const active = from === dates.from && to === dates.to;
            return (
              <a key={days} href={reportHref({ ...filters, ...dates, grain: days > 7 ? "day" : grain })}
                aria-current={active ? "true" : undefined}>
                Últimos {days} dias
              </a>
            );
          })}
        </div>
      </div>
      <Form action="/admin/analytics" prefetch={false} className={styles.filterForm} key={reportHref(filters)}>
        <label>De <input type="date" name="de" defaultValue={from} min="2000-01-01" max="9999-12-30" required /></label>
        <label>Até <input type="date" name="ate" defaultValue={to} min="2000-01-01" max="9999-12-30" required /></label>
        <label>Agrupar por
          <select name="intervalo" defaultValue={grain}>
            <option value="day">Dia</option>
            <option value="hour">Hora</option>
          </select>
        </label>
        <label>Seção visitada
          <select name="secao" defaultValue={section ?? ""}>
            <option value="">Todas as seções</option>
            {Object.entries(sectionLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <button type="submit" className={styles.action}><ListFilter aria-hidden="true" size={16} /> Aplicar filtros</button>
      </Form>
      {section && <p className={styles.note}>O relatório inclui os eventos das sessões que chegaram a {sectionLabels[section]} no período. O total de respostas salvas usa apenas as datas.</p>}
      {!error && to >= recentDates(1, now).to && <p className={styles.note}>O dia de hoje está em andamento. Intervalos futuros ainda não têm dados.</p>}
      {error && <p className={styles.warning} role="alert">{error}</p>}
    </section>
  );
}
