// Parsing shared by the CSV and Excel importers. No "@/..." imports, so it can
// run in the browser, in a server action, or in a standalone test.
import type { Workbook, CellValue } from "exceljs";
import { parseTime } from "./format";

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
  // Undefined means the file has no such column, so existing values are kept.
  admob_revenue?: number;
  inapp_revenue?: number;
  campaign_spend?: number;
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
  "admob revenue": "admob_revenue",
  revenue: "admob_revenue",
  inapp_revenue: "inapp_revenue",
  "in-app revenue": "inapp_revenue",
  inapp: "inapp_revenue",
  campaign_spend: "campaign_spend",
  "campaign spend": "campaign_spend",
  campaign: "campaign_spend",
  installs: "installs",
  install: "installs",
  uninstalls: "uninstalls",
  uninstall: "uninstalls",
  unistall: "uninstalls",
  // The "active_users" field now holds engagement time, so only columns that say
  // so are read into it; a count of active users would be taken for seconds.
  "engagement time": "active_users",
  engagement: "active_users",
  active_users: "ignore",
  "active users": "ignore",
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
const MONEY = ["admob_revenue", "inapp_revenue", "campaign_spend"] as const;
const COUNTS = ["installs", "uninstalls"] as const;
const isMoney = (f: Field) => (MONEY as readonly string[]).includes(f);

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
    for (const f of [...MONEY, ...COUNTS]) {
      if (r[f] !== undefined) m[f] = round2((m[f] ?? 0) + r[f]!);
    }
    // A time is not added up; the later row wins.
    if (r.active_users !== undefined) m.active_users = r.active_users;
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

/** Seconds from a time cell. Excel reads a typed 2:07 as 2 hours 7 minutes. */
function timeCell(v: string | number | Date | undefined): number | undefined {
  if (v instanceof Date) {
    const [h, m, s] = [v.getUTCHours(), v.getUTCMinutes(), v.getUTCSeconds()];
    return s === 0 ? h * 60 + m : m * 60 + s;
  }
  return typeof v === "string" ? parseTime(v) ?? undefined : undefined;
}

/** One file row. "skipped" = it has data but no usable app name or date. */
function toRow(
  appName: string,
  date: string | null,
  cells: [Field, string | number | Date | undefined][],
): ImportRow | "skipped" | null {
  const app = appName.replace(/\s+/g, " ").trim();
  const values: Partial<Record<Field, number>> = {};
  let hasData = false;
  for (const [field, v] of cells) {
    if (field === "active_users") {
      const seconds = timeCell(v);
      if (seconds !== undefined) {
        values[field] = seconds;
        hasData ||= seconds !== 0;
      }
      continue;
    }
    const num = typeof v === "number" ? v : typeof v === "string" ? cleanNumber(v) : undefined;
    if (num !== undefined) {
      values[field] = isMoney(field) ? round2(num) : Math.round(num);
      hasData ||= num !== 0;
    } else if (isMoney(field)) {
      values[field] = 0;
    }
  }
  if (!app || !date) return app || hasData ? "skipped" : null;
  return { ...values, app, date };
}

/** Splits CSV (or tab-separated text pasted from a spreadsheet) into cells. */
function splitRows(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, "");
  const sep = body.split("\n", 1)[0].includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch !== '"') cur += ch;
      else if (body[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && cur === "") quoted = true;
    else if (ch === sep) {
      row.push(cur);
      cur = "";
    } else if (ch === "\n") {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else if (ch !== "\r") cur += ch;
  }
  if (cur !== "" || row.length) rows.push([...row, cur]);
  return rows.filter((r) => r.some((c) => c.trim()));
}

export interface CsvResult {
  sheets: SheetImport[];
  /** True when the file does not say which account its rows belong to. */
  needsAccount: boolean;
  suggestedAccount: string;
  error?: string;
}

/**
 * Reads the dashboard's own CSV export, the "app,date,..." format, or one
 * account tab saved as CSV (Date, app name, metric columns).
 */
export function parseCsv(text: string): CsvResult {
  const [head, ...lines] = splitRows(text);
  const header = (head ?? []).map((h) => h.trim().toLowerCase());
  const appCol = header.includes("app") ? header.indexOf("app") : 1;
  const dateCol = header.indexOf("date");
  const accountCol = header.indexOf("account");
  const columns: [number, Field][] = [];
  header.forEach((h, i) => {
    const f = FIELD_SYNONYMS[h];
    if (f && f !== "ignore" && i !== appCol && i !== dateCol) columns.push([i, f]);
  });

  const needsAccount = accountCol === -1;
  const suggestedAccount =
    needsAccount && !header.includes("app") ? (head?.[1] ?? "").trim() : "";
  if (dateCol === -1 || columns.length === 0) {
    return {
      sheets: [],
      needsAccount,
      suggestedAccount,
      error: "The first line needs headings: Date, the app name column, and at least one value column such as Revenue.",
    };
  }

  const groups = new Map<string, SheetImport>();
  for (const cells of lines) {
    const account = needsAccount ? "" : (cells[accountCol] ?? "").trim();
    const item = toRow(
      cells[appCol] ?? "",
      parseFlexibleDate(cells[dateCol] ?? ""),
      columns.map(([i, field]) => [field, cells[i] ?? ""]),
    );
    if (!item) continue;
    let group = groups.get(appKey(account));
    if (!group) groups.set(appKey(account), (group = { account, rows: [], skipped: 0 }));
    // A row that names no account cannot be filed anywhere.
    if (item === "skipped" || (!needsAccount && !account)) group.skipped++;
    else group.rows.push(item);
  }
  const sheets = Array.from(groups.values()).map((g) => ({ ...g, rows: mergeRows(g.rows) }));
  return { sheets, needsAccount, suggestedAccount };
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
      const rawDate = plain(row.getCell(1).value);
      const item = toRow(
        String(plain(row.getCell(2).value) ?? ""),
        rawDate instanceof Date
          ? rawDate.toISOString().slice(0, 10)
          : typeof rawDate === "string"
            ? parseFlexibleDate(rawDate)
            : null,
        columns.map(([col, field]) => [field, plain(row.getCell(col).value)]),
      );
      if (item === "skipped") skipped++;
      else if (item) rows.push(item);
    });

    if (rows.length === 0 && skipped === 0) ignored.push(name);
    else sheets.push({ account: name, rows: mergeRows(rows), skipped });
  }

  return { sheets, ignored };
}
