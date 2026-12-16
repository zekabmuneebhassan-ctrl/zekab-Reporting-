"use client";

import { useState } from "react";
import { exportMetricsCsv, exportWorkbook } from "@/lib/actions";

interface Props {
  networks: { id: string; name: string }[];
  defaultFrom: string;
  defaultTo: string;
}

export function Exporter({ networks, defaultFrom, defaultTo }: Props) {
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const [networkId, setNetworkId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ rows: number } | null>(null);

  async function download(format: "excel" | "csv") {
    setBusy(true);
    setError(null);
    setResult(null);
    const account = networkId || undefined;
    let blob: Blob | null = null;
    let filename = "";
    let rows = 0;
    let failure: string | undefined;

    if (format === "excel") {
      const res = await exportWorkbook(from, to, account);
      failure = res.error;
      rows = res.rows ?? 0;
      if (res.ok && res.file && res.filename) {
        const bytes = Uint8Array.from(atob(res.file), (c) => c.charCodeAt(0));
        blob = new Blob([bytes], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        filename = res.filename;
      }
    } else {
      const res = await exportMetricsCsv(from, to, account);
      failure = res.error;
      rows = res.rows ?? 0;
      if (res.ok && res.csv && res.filename) {
        blob = new Blob([res.csv], { type: "text/csv;charset=utf-8;" });
        filename = res.filename;
      }
    }
    setBusy(false);

    if (!failure && rows === 0) {
      setError("No data in that range — nothing to export.");
      return;
    }
    if (!blob) {
      setError(failure ?? "Could not export.");
      return;
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setResult({ rows });
  }

  return (
    <div className="card max-w-xl p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label">From</label>
          <input
            type="date"
            className="input"
            value={from}
            max={to}
            onChange={(e) => {
              setFrom(e.target.value);
              setResult(null);
            }}
          />
        </div>
        <div>
          <label className="label">To</label>
          <input
            type="date"
            className="input"
            value={to}
            min={from}
            onChange={(e) => {
              setTo(e.target.value);
              setResult(null);
            }}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Account (optional)</label>
          <select
            className="input"
            value={networkId}
            onChange={(e) => {
              setNetworkId(e.target.value);
              setResult(null);
            }}
          >
            <option value="">All accounts</option>
            {networks.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-neg">
          {error}
        </p>
      )}
      {result && (
        <p className="mt-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-900">
          Downloaded {result.rows} row{result.rows === 1 ? "" : "s"}.
        </p>
      )}

      <div className="mt-4 flex gap-2">
        <button
          className="btn-primary"
          onClick={() => download("excel")}
          disabled={busy || !from || !to}
        >
          {busy ? "Preparing…" : "Download Excel"}
        </button>
        <button
          className="btn-ghost"
          onClick={() => download("csv")}
          disabled={busy || !from || !to}
        >
          Download CSV
        </button>
      </div>
    </div>
  );
}
