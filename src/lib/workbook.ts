// Builds the Excel export: monthly "Summary" tabs followed by one tab per
// account, matching the layout of the team's original spreadsheet.
import ExcelJS from "exceljs";
import { fmtTime } from "./format";

export interface WorkbookRow {
  date: string;
  network_name: string;
  app_name: string;
  active_users: number | null;
  installs: number | null;
  uninstalls: number | null;
  admob_revenue: number;
  inapp_revenue: number;
  campaign_spend: number;
}

const SUMMARY_MONEY = '"$"#,##0';
const DETAIL_MONEY = '"$"#,##0.00';
const PALETTES = [
  { group: "757070", head: "B7E1CD", body: "F2F2F2" },
  { group: "2F5496", head: "D9E2F3", body: "D9E2F3" },
  { group: "A64D79", head: "FEF2CB", body: "FEF2CB" },
  { group: "BF9000", head: "FEF2CB", body: "FEF2CB" },
];
const TOTAL_PURPLE = "7030A0";
/** Columns of an account tab that the summaries add up. */
const SOURCES = [
  { col: "G", key: "admob_revenue", label: "AdMob" },
  { col: "H", key: "inapp_revenue", label: "InApp" },
  { col: "I", key: "campaign_spend", label: "Camp" },
] as const;
const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "June",
  "July", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const round2 = (n: number) => Math.round(n * 100) / 100;
const fill = (rgb: string): ExcelJS.Fill => ({
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: `FF${rgb}` },
});
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const center: Partial<ExcelJS.Alignment> = { horizontal: "center" };

/** 1 -> A, 27 -> AA */
function colName(n: number): string {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  }
  return s;
}

/** Excel forbids some characters in tab names and limits them to 31. */
function sheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[[\]:*?/\\]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31) || "Account";
  let out = base;
  for (let i = 2; used.has(out.toLowerCase()); i++) out = `${base.slice(0, 27)} ${i}`;
  used.add(out.toLowerCase());
  return out;
}

export async function buildWorkbook(
  rows: WorkbookRow[],
  from: string,
  to: string,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();

  const byAccount = new Map<string, WorkbookRow[]>();
  for (const r of rows) {
    const list = byAccount.get(r.network_name);
    if (list) list.push(r);
    else byAccount.set(r.network_name, [r]);
  }
  const used = new Set<string>();
  const accounts = Array.from(byAccount.keys())
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ name, sheet: sheetName(name, used), rows: byAccount.get(name)! }));

  // Summary tabs go first, newest month first; older months are hidden.
  const months = Array.from(new Set(rows.map((r) => r.date.slice(0, 7)))).sort().reverse();
  months.forEach((month, i) => addSummary(wb, month, from, to, accounts, i > 1));
  accounts.forEach((a) => addAccount(wb, a.sheet, a.rows));

  return Buffer.from(await wb.xlsx.writeBuffer());
}

function addAccount(wb: ExcelJS.Workbook, name: string, rows: WorkbookRow[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", xSplit: 2, ySplit: 1 }] });
  const font = { name: "Arial", size: 10 };
  const widths = [13, 34, 14, 12, 12, 12, 13, 13, 13, 13];
  const formats = ["d-mmm-yy", "", "#,##0", "#,##0", "#,##0", "#,##0", ...Array(4).fill(DETAIL_MONEY)];
  ws.columns = widths.map((width, i) => ({
    width,
    style: { font, ...(formats[i] ? { numFmt: formats[i] } : {}) },
  }));

  const header = ws.addRow([
    "Date", name, "Engagement Time", "Install", "Unistall",
    "Gain/Loss", "Revenue", "InApp", "Campaign", "Net",
  ]);
  header.eachCell((c) => {
    c.font = { name: "Arial", size: 11, bold: true };
    c.alignment = center;
  });

  const sorted = [...rows].sort(
    (a, b) => a.date.localeCompare(b.date) || a.app_name.localeCompare(b.app_name),
  );
  for (const r of sorted) {
    const n = ws.rowCount + 1;
    const hasInstalls = r.installs !== null || r.uninstalls !== null;
    ws.addRow([
      utc(r.date),
      r.app_name,
      fmtTime(r.active_users) || null,
      r.installs,
      r.uninstalls,
      hasInstalls
        ? { formula: `D${n}-E${n}`, result: (r.installs ?? 0) - (r.uninstalls ?? 0) }
        : null,
      r.admob_revenue,
      r.inapp_revenue,
      r.campaign_spend,
      {
        formula: `G${n}+H${n}-I${n}`,
        result: round2(r.admob_revenue + r.inapp_revenue - r.campaign_spend),
      },
    ]);
  }
}

function addSummary(
  wb: ExcelJS.Workbook,
  month: string,
  from: string,
  to: string,
  accounts: { name: string; sheet: string; rows: WorkbookRow[] }[],
  hidden: boolean,
) {
  const [year, m] = month.split("-").map(Number);
  const ws = wb.addWorksheet(`Summary - ${MONTH_NAMES[m - 1]} ${year}`, {
    state: hidden ? "hidden" : "visible",
    views: [{ state: "frozen", xSplit: 1, ySplit: 2 }],
  });

  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(new Date(Date.UTC(year, m, 0)).getUTCDate()).padStart(2, "0")}`;
  const days: string[] = [];
  for (
    let d = utc(from > monthStart ? from : monthStart);
    d <= utc(to < monthEnd ? to : monthEnd);
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    days.push(d.toISOString().slice(0, 10));
  }

  const firstRow = 3;
  const lastRow = firstRow + days.length - 1;
  const totalRow = lastRow + 1;
  /** Each group is AdMob, InApp, Camp, Net plus a narrow spacer column. */
  const startCol = (i: number) => 2 + i * 5;
  const totalStart = startCol(accounts.length);

  ws.getColumn(1).width = 13;
  for (let i = 0; i <= accounts.length; i++) {
    for (let k = 0; k < 4; k++) ws.getColumn(startCol(i) + k).width = 10;
    ws.getColumn(startCol(i) + 4).width = 1.5;
  }

  const paint = (
    row: number,
    col: number,
    value: ExcelJS.CellValue,
    rgb: string,
    opts: { bold?: boolean; color?: string; size?: number; numFmt?: string } = {},
  ) => {
    const cell = ws.getCell(row, col);
    cell.value = value;
    cell.fill = fill(rgb);
    cell.font = {
      name: "Calibri",
      size: opts.size ?? 11,
      bold: opts.bold,
      color: { argb: `FF${opts.color ?? "000000"}` },
    };
    cell.alignment = center;
    if (opts.numFmt) cell.numFmt = opts.numFmt;
  };

  paint(1, 1, " DATE", "FFFFFF", { bold: true, color: "FF0000", size: 13 });
  paint(2, 1, "Started", "D8D8D8", { bold: true });
  days.forEach((d, j) => paint(firstRow + j, 1, utc(d), "D8D8D8", { numFmt: "d-mmm-yyyy" }));
  paint(totalRow, 1, "Total", "AEABAB", { bold: true });

  // totals[j][s] = sum across accounts for day j, source s
  const totals = days.map(() => [0, 0, 0]);

  const addGroup = (
    start: number,
    title: string,
    colors: { group: string; head: string; body: string; headText?: string },
    value: (j: number, s: number) => ExcelJS.CellValue,
    amounts: number[][],
  ) => {
    ws.mergeCells(1, start, 1, start + 3);
    paint(1, start, title, colors.group, { bold: true, color: "FFFFFF", size: 12 });
    [...SOURCES.map((s) => s.label), "Net"].forEach((label, k) =>
      paint(2, start + k, label, colors.head, { bold: true, color: colors.headText }),
    );

    days.forEach((_, j) => {
      const r = firstRow + j;
      SOURCES.forEach((_s, s) =>
        paint(r, start + s, value(j, s), colors.body, { numFmt: SUMMARY_MONEY }),
      );
      const [a, i, c] = [0, 1, 2].map((s) => `${colName(start + s)}${r}`);
      const net = round2(amounts[j][0] + amounts[j][1] - amounts[j][2]);
      paint(r, start + 3, { formula: `${a}+${i}-${c}`, result: net }, colors.body, {
        numFmt: SUMMARY_MONEY,
      });
    });

    for (let k = 0; k < 4; k++) {
      const col = colName(start + k);
      const sum = amounts.reduce((t, v) => t + (k < 3 ? v[k] : v[0] + v[1] - v[2]), 0);
      paint(
        totalRow,
        start + k,
        { formula: `SUM(${col}${firstRow}:${col}${lastRow})`, result: round2(sum) },
        k === 3 ? "C5E0B3" : "AEABAB",
        { bold: true, numFmt: SUMMARY_MONEY },
      );
    }
  };

  accounts.forEach((account, i) => {
    const daily = new Map<string, number[]>();
    for (const r of account.rows) {
      const v = daily.get(r.date) ?? [0, 0, 0];
      SOURCES.forEach((src, s) => (v[s] += r[src.key]));
      daily.set(r.date, v);
    }
    const amounts = days.map((d) => (daily.get(d) ?? [0, 0, 0]).map(round2));
    amounts.forEach((v, j) => v.forEach((x, s) => (totals[j][s] = round2(totals[j][s] + x))));

    const ref = `'${account.sheet.replace(/'/g, "''")}'`;
    addGroup(
      startCol(i),
      account.name,
      PALETTES[Math.min(i, PALETTES.length - 1)],
      (j, s) => ({
        formula: `SUMIFS(${ref}!$${SOURCES[s].col}:$${SOURCES[s].col},${ref}!$A:$A,$A${firstRow + j})`,
        result: amounts[j][s],
      }),
      amounts,
    );
  });

  addGroup(
    totalStart,
    "TOTAL REVENUE",
    { group: TOTAL_PURPLE, head: TOTAL_PURPLE, body: "F2F2F2", headText: "FFFFFF" },
    (j, s) => ({
      formula: accounts.map((_, i) => `${colName(startCol(i) + s)}${firstRow + j}`).join("+"),
      result: totals[j][s],
    }),
    totals,
  );
}
