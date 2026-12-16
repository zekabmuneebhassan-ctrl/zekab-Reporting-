"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  bulkImportSmart,
  deleteOldData,
  exportWorkbook,
  getImportSnapshot,
  restoreForImport,
} from "@/lib/actions";
import { parseCsv, parseWorkbook, type SheetImport } from "@/lib/import-parse";
import { planImport, type ImportMode, type Snapshot } from "@/lib/import-plan";

const CHUNK = 1000;

interface Loaded {
  name: string;
  sheets: SheetImport[];
  ignored: string[];
  needsAccount: boolean;
}

/** CSV files saved by Excel are often not UTF-8. */
function decode(buf: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

function downloadBase64(base64: string, filename: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes]));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const n = (x: number) => x.toLocaleString("en-US");

export function Importer({
  accounts,
  isAdmin,
}: {
  accounts: string[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [file, setFile] = useState<Loaded | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [mode, setMode] = useState<ImportMode>("update");
  const [account, setAccount] = useState("");
  const [text, setText] = useState("");
  const [typed, setTyped] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Recomputed on every change of file, account or choice.
  const sheets = file
    ? file.needsAccount
      ? file.sheets.map((s) => ({ ...s, account: account.trim() }))
      : file.sheets
    : [];
  const accountMissing = !!file?.needsAccount && !account.trim();
  const plan =
    file && snapshot && !accountMissing
      ? planImport(sheets, snapshot, mode, isAdmin)
      : null;

  const toSave = plan?.accounts.reduce((t, a) => t + a.toSave.length, 0) ?? 0;
  const toDelete = plan
    ? plan.remove.totalRows + plan.remove.totalApps + plan.remove.accountIds.length
    : 0;
  const fileRows = sheets.reduce((t, s) => t + s.rows.length, 0);
  const skippedInFile = sheets.reduce((t, s) => t + s.skipped, 0);
  const nothingToDo =
    !!plan && toSave === 0 && toDelete === 0 &&
    plan.restore.accountIds.length === 0 && plan.restore.appIds.length === 0;

  function reset() {
    setFile(null);
    setSnapshot(null);
    setTyped("");
    setError(null);
    setStatus(null);
  }

  /** Reads the dashboard's current data, then shows the preview. */
  async function preview(loaded: Loaded, suggestedAccount: string) {
    setStatus("Comparing with the dashboard…");
    const res = await getImportSnapshot();
    if (!res.ok || !res.snapshot) {
      setError(res.error ?? "Could not read the dashboard data.");
      setStatus(null);
      return;
    }
    setSnapshot(res.snapshot);
    setAccount(suggestedAccount);
    setFile(loaded);
    setStatus(null);
  }

  async function readCsv(content: string, name: string) {
    const res = parseCsv(content);
    if (res.error) {
      setError(res.error);
      return;
    }
    await preview(
      { name, sheets: res.sheets, ignored: [], needsAccount: res.needsAccount },
      res.suggestedAccount,
    );
  }

  async function read(f: File) {
    reset();
    setBusy(true);
    setStatus("Reading file…");
    try {
      if (/\.xlsx$/i.test(f.name)) {
        const ExcelJS = (await import("exceljs")).default;
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await f.arrayBuffer());
        const res = parseWorkbook(wb);
        if (res.sheets.length === 0) {
          setError("No account tabs found. Each tab needs a Date column, an app column and value columns.");
          setStatus(null);
        } else {
          await preview({ name: f.name, ...res, needsAccount: false }, "");
        }
      } else if (/\.(csv|txt|tsv)$/i.test(f.name)) {
        await readCsv(decode(await f.arrayBuffer()), f.name);
        setStatus(null);
      } else {
        setError("Please choose an Excel (.xlsx) or CSV (.csv) file.");
        setStatus(null);
      }
    } catch {
      setStatus(null);
      setError("Could not read that file.");
    }
    setBusy(false);
  }

  async function run() {
    if (!plan) return;
    const replacing = mode === "replace";
    setBusy(true);
    setError(null);
    const fail = (message: string) => {
      setError(message);
      setStatus(null);
      setBusy(false);
    };

    try {
      // A backup of the current data goes to the user's PC before any delete.
      if (replacing && snapshot && snapshot.rows.length > 0) {
        setStatus("Downloading a backup of the current data…");
        const backup = await exportWorkbook("1900-01-01", "2999-12-31");
        if (!backup.ok || !backup.file) {
          return fail(`Could not make the backup, so nothing was changed. ${backup.error ?? ""}`);
        }
        const today = new Date().toISOString().slice(0, 10);
        downloadBase64(backup.file, `backup_before_import_${today}.xlsx`);
      }

      if (replacing) {
        const res = await restoreForImport(plan.restore.accountIds, plan.restore.appIds);
        if (!res.ok) return fail(res.error ?? "Could not restore deleted apps.");
      }

      let done = 0;
      for (const a of plan.accounts) {
        for (let i = 0; i < a.toSave.length; i += CHUNK) {
          setStatus(`Saving ${a.account}… ${n(done)} of ${n(toSave)}`);
          const res = await bulkImportSmart(a.account, a.toSave.slice(i, i + CHUNK));
          if (!res.ok) {
            return fail(
              `${a.account}: ${res.error} (${n(done)} entries were saved before this. No old data was deleted.)`,
            );
          }
          done += res.inserted ?? 0;
        }
      }

      // Old data is removed only once all the new data is safely saved.
      if (replacing) {
        const { rowIds, appIds, accountIds } = plan.remove;
        for (let i = 0; i === 0 || i < rowIds.length; i += 2000) {
          setStatus("Removing old data…");
          const last = i + 2000 >= rowIds.length;
          const res = await deleteOldData({
            rowIds: rowIds.slice(i, i + 2000),
            appIds: last ? appIds : [],
            accountIds: last ? accountIds : [],
            twelveHour: last,
          });
          if (!res.ok) {
            return fail(`The new data is saved, but removing old data failed: ${res.error}`);
          }
        }
      }

      setFile(null);
      setSnapshot(null);
      setTyped("");
      setText("");
      setStatus(
        replacing
          ? `Done. The dashboard now holds the data from your file (${n(done)} entries written, ${n(plan.remove.totalRows)} old entries removed).`
          : `Done. ${n(done)} entries added or updated.`,
      );
      setBusy(false);
      router.refresh();
    } catch {
      fail("The connection failed part way. Choose the file again to see what is left to do.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="label mb-0">Excel or CSV file</div>
            <p className="text-xs text-gray-500">
              Excel: one tab per account. CSV: headings Date, app name and value
              columns. Nothing is saved until you press the button below the
              preview.
            </p>
          </div>
          <label
            className={`btn-primary cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}
          >
            Choose file from PC
            <input
              type="file"
              accept=".xlsx,.csv,.txt,.tsv"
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

        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-gray-500">
            Or paste data instead
          </summary>
          <textarea
            className="input mt-2 h-32 font-mono text-xs"
            placeholder={"Date,App,Revenue,InApp,Campaign\n2026-12-15,My App,5.12,0,0"}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button
            className="btn-ghost mt-2"
            disabled={busy || !text.trim()}
            onClick={async () => {
              reset();
              setBusy(true);
              await readCsv(text, "pasted data");
              setBusy(false);
            }}
          >
            Preview
          </button>
        </details>

        {error && (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-neg">{error}</p>
        )}
        {status && <p className="mt-3 text-sm text-gray-600">{status}</p>}
      </div>

      {file && (
        <div className="card p-4">
          <div className="text-sm font-semibold text-gray-700">{file.name}</div>

          {file.needsAccount && (
            <div className="mt-3">
              <label className="label">Which account is this data for?</label>
              <input
                className="input w-64"
                list="known-accounts"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                placeholder="e.g. Infotronix"
              />
              <datalist id="known-accounts">
                {accounts.map((a) => (
                  <option key={a} value={a} />
                ))}
              </datalist>
            </div>
          )}

          <fieldset className="mt-4 space-y-2" disabled={busy}>
            <label className="flex cursor-pointer gap-2 text-sm">
              <input
                type="radio"
                name="mode"
                checked={mode === "update"}
                onChange={() => setMode("update")}
              />
              <span>
                <b>Replace and add.</b> New dates and apps are added. Changed
                values are replaced with the file&apos;s values. Unchanged entries
                are ignored, and nothing is deleted.
              </span>
            </label>
            {isAdmin && (
              <label className="flex cursor-pointer gap-2 text-sm">
                <input
                  type="radio"
                  name="mode"
                  checked={mode === "replace"}
                  onChange={() => {
                    setMode("replace");
                    setTyped("");
                  }}
                />
                <span>
                  <b>Delete old data and use only this file.</b> Afterwards the
                  dashboard holds exactly what is in the file.
                </span>
              </label>
            )}
          </fieldset>

          {plan && (
            <>
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full">
                  <thead className="border-b border-gray-100">
                    <tr>
                      <th className="th">Account</th>
                      <th className="th text-right">New entries</th>
                      <th className="th text-right">Changed</th>
                      <th className="th text-right">Same (ignored)</th>
                      <th className="th">New apps</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.accounts.map((a) => (
                      <tr key={a.account} className="border-b border-gray-50">
                        <td className="td">
                          {a.account}
                          {a.isNew && <span className="ml-2 text-xs text-brand-600">new account</span>}
                          {a.skippedDeleted > 0 && (
                            <div className="text-xs text-gray-500">
                              {n(a.skippedDeleted)} skipped (deleted app or account)
                            </div>
                          )}
                          {a.skippedNotAllowed > 0 && (
                            <div className="text-xs text-neg">
                              {n(a.skippedNotAllowed)} skipped (only an admin can add new apps)
                            </div>
                          )}
                        </td>
                        <td className="td text-right">{n(a.added)}</td>
                        <td className="td text-right">{n(a.changed)}</td>
                        <td className="td text-right text-gray-400">{n(a.same)}</td>
                        <td className="td text-xs">{a.newApps.join(", ") || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {file.ignored.length > 0 && (
                <p className="mt-2 text-xs text-gray-500">
                  Tabs not imported: {file.ignored.join(", ")}
                </p>
              )}
              {skippedInFile > 0 && (
                <p className="mt-2 text-xs text-neg">
                  {n(skippedInFile)} row(s) in the file have no date, app or
                  account, and will be left out.
                </p>
              )}

              {mode === "replace" && (
                <div className="mt-3 rounded-lg bg-red-50 px-3 py-3 text-sm text-neg">
                  <p>
                    This permanently deletes {n(plan.remove.totalRows)} old
                    entries, {n(plan.remove.totalApps)} apps and{" "}
                    {n(plan.remove.accountIds.length)} accounts that are not in
                    this file, plus all 12-hour reports. An Excel backup of the
                    current data downloads first (it does not include 12-hour
                    reports).
                  </p>
                  <label className="mt-2 block">
                    Type DELETE to confirm:{" "}
                    <input
                      className="input ml-1 inline-block w-32"
                      value={typed}
                      onChange={(e) => setTyped(e.target.value)}
                    />
                  </label>
                </div>
              )}

              {nothingToDo && mode === "update" ? (
                <p className="mt-3 text-sm font-medium text-pos">
                  Nothing to update. The dashboard already matches this file.
                </p>
              ) : (
                <button
                  className="btn-primary mt-3"
                  onClick={run}
                  disabled={
                    busy || fileRows === 0 ||
                    (mode === "replace" ? typed !== "DELETE" : toSave === 0)
                  }
                >
                  {busy
                    ? "Working…"
                    : mode === "replace"
                      ? "Delete old data and import"
                      : `Add or replace ${n(toSave)} entries`}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
