import type { Metric } from "@/lib/analytics/behavioral/privacy";

const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
export const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });
const states = { suppressed: "Protegido", missing: "Sem dados", no_coverage: "Sem cobertura", unavailable: "Não se aplica" };

export function duration(ms: number) {
  const seconds = Math.round(ms / 1000);
  if (ms > 0 && seconds === 0) return "< 1 s";
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${seconds % 60} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export function display(metric: Metric, kind: "number" | "percent" | "duration" = "number") {
  if (metric.state !== "ok") return states[metric.state];
  return kind === "duration" ? duration(metric.value) : kind === "percent"
    ? percent.format(metric.value) : decimal.format(metric.value);
}
