export type CsvCell = string | number | boolean | null;
export type CsvTable = { columns: readonly string[]; rows: CsvCell[][] };

function escapeCell(value: CsvCell) {
  if (value === null) return "";
  if (typeof value !== "string") return String(value);
  // Protect spreadsheet readers from formula prefixes, including full-width variants.
  const safe = /^[\s\u0000-\u001f]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function serializeCsv(table: CsvTable) {
  return "\uFEFF" + [table.columns, ...table.rows].map(row => row.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}
