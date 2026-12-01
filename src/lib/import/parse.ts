import Papa from "papaparse";
import * as XLSX from "xlsx";

export const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 100_000;

export type ParsedFile = { headers: string[]; rows: Array<Record<string, string>> };

/** Validates + parses CSV/XLSX. Throws on unsupported/oversized/malformed input. */
export function parseImportFile(name: string, buf: ArrayBuffer | Buffer): ParsedFile {
  const size = (buf as ArrayBuffer).byteLength ?? (buf as Buffer).length;
  if (size > MAX_IMPORT_BYTES) throw new Error(`File too large (max ${MAX_IMPORT_BYTES / 1024 / 1024} MB)`);
  const lower = name.toLowerCase();
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    let text = new TextDecoder("utf-8").decode(buf as ArrayBuffer);
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    // Excel TR exports often use ';'
    const res = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: "greedy", transformHeader: (h) => h.trim(), delimitersToGuess: [",", ";", "\t", "|"] });
    const headers = dedupeHeaders(res.meta.fields ?? []);
    if (!headers.length) throw new Error("No header row found");
    return { headers, rows: limit(res.data) };
  }
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    const wb = XLSX.read(buf, { type: "buffer", cellDates: true, cellFormula: false, cellHTML: false });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) throw new Error("Workbook has no sheets");
    const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "", raw: false });
    const headers = dedupeHeaders(Object.keys(raw[0] ?? {}).map((h) => h.trim()));
    const rows = raw.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim(), v == null ? "" : String(v)])));
    return { headers, rows: limit(rows) };
  }
  throw new Error("Unsupported file type (use .csv or .xlsx)");
}

function limit<T>(rows: T[]): T[] {
  if (rows.length > MAX_IMPORT_ROWS) throw new Error(`Too many rows (max ${MAX_IMPORT_ROWS})`);
  return rows;
}

function dedupeHeaders(h: string[]): string[] {
  const seen = new Map<string, number>();
  return h.map((x) => {
    const n = seen.get(x) ?? 0;
    seen.set(x, n + 1);
    return n ? `${x}_${n + 1}` : x;
  });
}

/** Neutralise spreadsheet formula injection when exporting CSV. */
export function csvSafe(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function toCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
  return Papa.unparse({ fields: headers, data: rows.map((r) => headers.map((h) => csvSafe(r[h]))) });
}
