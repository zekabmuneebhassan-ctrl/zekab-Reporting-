"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { bulkImportSmart } from "@/lib/actions";
import { parseWorkbook, type SheetImport } from "@/lib/import-parse";

const CHUNK = 1000;
const money = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD" });

export function WorkbookImporter() {
  const router = useRouter();
  const [sheets, setSheets] = useState<SheetImport[]>([]);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const total = sheets.reduce((t, s) => t + s.rows.length, 0);

  async function read(file: File) {
    setBusy(true);
    setError(null);
    setStatus("Reading file…");
    setSheets([]);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const res = parseWorkbook(wb);
      setSheets(res.sheets);
      setIgnored(res.ignored);
      setStatus(null);
      if (res.sheets.length === 0) {
        setError("No account tabs found. Each tab needs a Date column, an app column and metric columns.");
      }
    } catch {
      setStatus(null);
      setError("Could not read that file. Please choose an .xlsx workbook.");
    }
    setBusy(false);
  }

  async function importAll() {
    setBusy(true);
    setError(null);
    let done = 0;
    for (const sheet of sheets) {
      for (let i = 0; i < sheet.rows.length; i += CHUNK) {
        setStatus(`Importing ${sheet.account}… ${done} of ${total} rows`);
        const res = await bulkImportSmart(sheet.account, sheet.rows.slice(i, i + CHUNK));
        if (!res.ok) {
          setError(`${sheet.account}: ${res.error} (${done} rows were imported before this)`);
          setStatus(null);
          setBusy(false);
          return;
        }
        done += res.inserted ?? 0;
      }
    }
    setStatus(`Imported ${done} rows.`);
    setSheets([]);
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="card mb-4 p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="label mb-0">Excel file</div>
          <p className="text-xs text-gray-500">
            One tab per account (the tab name is the account), with Date, app
            name and metric columns. Summary tabs are skipped.
          </p>
        </div>
        <label className={`btn-primary cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}>
          Choose Excel file
          <input
            type="file"
            accept=".xlsx"
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) read(f);
            }}
          />
        </label>
      </div>

      {error && (
        <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-neg">{error}</p>
      )}
      {status && <p className="mt-3 text-sm text-gray-600">{status}</p>}

      {sheets.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full">
            <thead className="border-b border-gray-100">
              <tr>
                <th className="th">Account</th>
                <th className="th text-right">Apps</th>
                <th className="th text-right">Rows</th>
                <th className="th">Dates</th>
                <th className="th text-right">Revenue</th>
                <th className="th text-right">Campaign</th>
              </tr>
            </thead>
            <tbody>
              {sheets.map((s) => {
                const dates = s.rows.map((r) => r.date).sort();
                return (
                  <tr key={s.account} className="border-b border-gray-50">
                    <td className="td">
                      {s.account}
                      {s.skipped > 0 && (
                        <span className="ml-2 text-xs text-neg">
                          {s.skipped} row(s) without a date or app name will be skipped
                        </span>
                      )}
                    </td>
                    <td className="td text-right">
                      {new Set(s.rows.map((r) => r.app.toLowerCase())).size}
                    </td>
                    <td className="td text-right">{s.rows.length}</td>
                    <td className="td">
                      {dates.length ? `${dates[0]} to ${dates[dates.length - 1]}` : "—"}
                    </td>
                    <td className="td text-right">
                      {money(s.rows.reduce((t, r) => t + r.admob_revenue + r.inapp_revenue, 0))}
                    </td>
                    <td className="td text-right">
                      {money(s.rows.reduce((t, r) => t + r.campaign_spend, 0))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {ignored.length > 0 && (
            <p className="mt-2 text-xs text-gray-500">Tabs not imported: {ignored.join(", ")}</p>
          )}
          <p className="mt-2 text-xs text-gray-500">
            Data already saved for the same app and date will be replaced by the file.
          </p>
          <button className="btn-primary mt-2" onClick={importAll} disabled={busy || total === 0}>
            {busy ? "Importing…" : `Import ${total} rows`}
          </button>
        </div>
      )}
    </div>
  );
}
