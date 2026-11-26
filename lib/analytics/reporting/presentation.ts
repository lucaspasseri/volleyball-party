const integerFormat = new Intl.NumberFormat("pt-BR");
const percentFormat = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

export const number = (value: number) => integerFormat.format(value);
export const percent = (value: number | null) => value === null ? "—" : percentFormat.format(value);
export function duration(seconds: number | null) {
  if (seconds === null) return "—";
  const rounded = Math.round(seconds);
  const minutes = Math.floor(rounded / 60);
  const remainder = rounded % 60;
  return minutes ? `${minutes} min ${remainder} s` : `${remainder} s`;
}
