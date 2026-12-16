// Parsing shared by the CSV and Excel importers. No "@/..." imports, so it can
// run in the browser, in a server action, or in a standalone test.
import type { Workbook, CellValue } from "exceljs";

export type Field =
  | "admob_revenue"
  | "inapp_revenue"
  | "campaign_spend"
  | "installs"
  | "uninstalls"
  | "active_users";

export interface ImportRow {
  app: string;
  date: string;
  admob_revenue: number;
  inapp_revenue: number;
  campaign_spend: number;
  installs?: number;
  uninstalls?: number;
  active_users?: number;
}

export interface SheetImport {
  account: string;
  rows: ImportRow[];
  skipped: number;
}

// Recognizes both the strict column names AND the loose names used in the
// original per-account worksheets (e.g. "Revenue", "Install", "Unistall" —
// yes, that's a typo in the source data we mirror on purpose).
export const FIELD_SYNONYMS: Record<string, Field | "ignore"> = {
  admob_revenue: "admob_revenue",
  revenue: "admob_revenue",
  inapp_revenue: "inapp_revenue",
  inapp: "inapp_revenue",
  campaign_spend: "campaign_spend",
  campaign: "campaign_spend",
  installs: "installs",
  install: "installs",
  uninstalls: "uninstalls",
  uninstall: "uninstalls",
  unistall: "uninstalls",
  active_users: "active_users",
  "active users": "active_users",
  "gain/loss": "ignore",
  gain_loss: "ignore",
  net: "ignore",
};

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

function toIso(y: number, monthZeroBased: number, d: number): string | null {
  if (monthZeroBased < 0 || monthZeroBased > 11 || d < 1 || d > 31) return null;
  const mm = String(monthZeroBased + 1).padStart(2, "0");
  const dd = String(d).padStart(2, "0");
  return `${y}-${mm}-${dd}`;
}

/** Accepts ISO, "1-Feb-26" / "15-Feb-2026", and "M/D/YYYY" — the formats
 * that actually show up when people paste out of a spreadsheet. */
export function parseFlexibleDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  let m = s.match(/^(\d{1,2})-([A-Za-z]{3,})-(\d{2,4})$/);
  if (m) {
    const day = Number(m[1]);
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mon === undefined) return null;
    const year = Number(m[3]) < 100 ? Number(m[3]) + 2000 : Number(m[3]);
    return toIso(year, mon, day);
  }

  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    const year = Number(m[3]) < 100 ? Number(m[3]) + 2000 : Number(m[3]);
    return toIso(year, Number(m[1]) - 1, Number(m[2]));
  }

  const d = new Date(s);
  if (!isNaN(d.getTime())) return toIso(d.getFullYear(), d.getMonth(), d.getDate());
  return null;
}

export function cleanNumber(raw?: string): number | undefined {
  if (raw === undefined) return undefined;
  const s = raw.replace(/[$,\s]/g, "");
  if (s === "") return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/** App names that differ only in capitals or spacing are the same app. */
export function appKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, "");
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Adds together rows for the same app and date; the database allows only one. */
export function mergeRows(rows: ImportRow[]): ImportRow[] {
  const merged = new Map<string, ImportRow>();
  for (const r of rows) {
    const key = `${appKey(r.app)}|${r.date}`;
    const m = merged.get(key);
    if (!m) {
      merged.set(key, { ...r });
      continue;
    }
    m.admob_revenue = round2(m.admob_revenue + r.admob_revenue);
    m.inapp_revenue = round2(m.inapp_revenue + r.inapp_revenue);
    m.campaign_spend = round2(m.campaign_spend + r.campaign_spend);
    for (const f of ["installs", "uninstalls", "active_users"] as const) {
      if (r[f] !== undefined) m[f] = (m[f] ?? 0) + r[f]!;
    }
  }
  return Array.from(merged.values());
}

/** Unwraps formulas, rich text and links to the plain value Excel shows. */
function plain(v: CellValue): string | number | Date | undefined {
  if (v === null || v === undefined) return undefined;
  if (v instanceof Date || typeof v === "string" || typeof v === "number") return v;
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("text" in v) return String(v.text);
    if ("result" in v) return plain(v.result as CellValue);
  }
  return undefined;
}

/**
 * Reads a workbook laid out as one tab per account: Date, app name, then metric
 * columns. The tab name is the account (the app column's heading is not
 * reliable). "Summary" tabs are derived from the others, so they are skipped.
 */
export function parseWorkbook(wb: Workbook): {
  sheets: SheetImport[];
  ignored: string[];
} {
  const sheets: SheetImport[] = [];
  const ignored: string[] = [];

  for (const ws of wb.worksheets) {
    const name = ws.name.trim();
    if (/^summary/i.test(name)) continue;

    const heading = (col: number) =>
      String(plain(ws.getRow(1).getCell(col).value) ?? "").trim().toLowerCase();
    const columns: [number, Field][] = [];
    for (let col = 3; col <= ws.columnCount; col++) {
      const f = FIELD_SYNONYMS[heading(col)];
      if (f && f !== "ignore") columns.push([col, f]);
    }
    if (heading(1) !== "date" || columns.length === 0) {
      ignored.push(name);
      continue;
    }

    const rows: ImportRow[] = [];
    let skipped = 0;
    ws.eachRow((row, n) => {
      if (n === 1) return;
      const app = String(plain(row.getCell(2).value) ?? "").replace(/\s+/g, " ").trim();
      const values: Partial<Record<Field, number>> = {};
      for (const [col, field] of columns) {
        const v = plain(row.getCell(col).value);
        const num = typeof v === "number" ? v : typeof v === "string" ? cleanNumber(v) : undefined;
        if (num === undefined) continue;
        const isMoney =
          field === "admob_revenue" || field === "inapp_revenue" || field === "campaign_spend";
        values[field] = isMoney ? round2(num) : Math.round(num);
      }

      const rawDate = plain(row.getCell(1).value);
      const date =
        rawDate instanceof Date
          ? rawDate.toISOString().slice(0, 10)
          : typeof rawDate === "string"
            ? parseFlexibleDate(rawDate)
            : null;

      if (!app || !date) {
        // Count real data we had to leave out, not blank or formula-only rows.
        if (app || Object.values(values).some((x) => x)) skipped++;
        return;
      }
      rows.push({
        admob_revenue: 0,
        inapp_revenue: 0,
        campaign_spend: 0,
        ...values,
        app,
        date,
      });
    });

    if (rows.length === 0 && skipped === 0) ignored.push(name);
    else sheets.push({ account: name, rows: mergeRows(rows), skipped });
  }

  return { sheets, ignored };
}
