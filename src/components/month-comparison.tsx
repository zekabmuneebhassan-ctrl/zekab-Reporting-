"use client";

import { useEffect, useRef, useState } from "react";
import { money, monthLabel, fmtDate, pctChange } from "@/lib/format";
import { MonthCompareChart } from "@/components/charts";
import type { MonthTotals } from "@/lib/queries";

/** One year, this month back to the same month last year: what fits before scrolling or picking. */
const WINDOW_MONTHS = 13;

function shortMonth(ym: string, year: "2-digit" | "numeric" = "2-digit") {
  const [y, mo] = ym.split("-").map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString("en-US", { month: "short", year });
}

/** A dropdown of months with a tick box each, so any number of months stays tidy. */
function MonthDropdown({
  months,
  picked,
  onToggle,
}: {
  /** Newest first. */
  months: string[];
  picked: string[];
  onToggle: (ym: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // Clicking elsewhere or pressing Escape closes the list.
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="input flex w-60 items-center justify-between gap-2 text-left"
      >
        <span>
          {picked.length === 0
            ? "All months"
            : picked.length === 1
              ? monthLabel(picked[0])
              : `${picked.length} months picked`}
        </span>
        <span aria-hidden className="text-gray-400">▾</span>
      </button>
      {open && (
        <div className="absolute left-0 z-30 mt-1 max-h-64 w-60 overflow-y-auto overscroll-contain rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
          {months.map((ym) => (
            <label
              key={ym}
              className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
            >
              <input type="checkbox" checked={picked.includes(ym)} onChange={() => onToggle(ym)} />
              {monthLabel(ym)}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/** Month totals as a chart and a table, for every month or the ones picked. */
export function MonthComparison({
  totals,
  selected,
  unfinished,
  upTo,
}: {
  /** Every month with data, oldest first. */
  totals: MonthTotals[];
  selected: string;
  unfinished: string | null;
  upTo: string | null;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (ym: string) =>
    setPicked((now) => (now.includes(ym) ? now.filter((m) => m !== ym) : [...now, ym]));

  const shown = picked.length ? totals.filter((t) => picked.includes(t.ym)) : totals;
  // The chart cannot scroll, so until months are picked it draws the latest year.
  const charted = picked.length ? shown : shown.slice(-WINDOW_MONTHS);
  const round = (v: number) => Math.round(v * 100) / 100;
  const soFar = (ym: string) => (ym === unfinished ? " (so far)" : "");

  return (
    <div className="card mb-4 p-4">
      <h2 className="text-sm font-semibold text-gray-700">Month by month</h2>
      {unfinished && upTo && (
        <p className="text-xs text-gray-500">
          {monthLabel(unfinished)} is not finished yet (data up to {fmtDate(upTo)}).
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-gray-500">Pick months to compare:</span>
        <MonthDropdown
          months={totals.map((t) => t.ym).reverse()}
          picked={picked}
          onToggle={toggle}
        />
        {picked.length > 0 && (
          <button type="button" className="btn-ghost" onClick={() => setPicked([])}>
            Clear selection
          </button>
        )}
      </div>

      <div className="mt-3">
        <MonthCompareChart
          data={charted.map((t) => ({
            label: shortMonth(t.ym) + soFar(t.ym),
            admob: round(t.admob),
            inapp: round(t.inapp),
            spend: round(t.spend),
            net: round(t.net),
          }))}
        />
      </div>
      {/* About a year of rows; older months are reached by scrolling inside the box. */}
      <div className="mt-3 max-h-[36rem] overflow-auto">
        <table className="min-w-full [&_td]:px-2 [&_th]:px-2">
          <thead>
            <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:bg-white [&>th]:shadow-[0_1px_0_#f3f4f6]">
              <th className="th">Month</th>
              <th className="th text-right">AdMob</th>
              <th className="th text-right">In-app</th>
              <th className="th text-right">Spend</th>
              <th className="th text-right">Net</th>
              <th className="th text-right">
                {picked.length ? "Net vs earlier pick" : "Net vs month before"}
              </th>
            </tr>
          </thead>
          <tbody className="whitespace-nowrap">
            {/* Newest month first; the chart above still reads oldest to newest. */}
            {shown
              .map((t, i) => {
                const earlier = shown[i - 1];
                return { t, earlier, change: earlier ? pctChange(t.net, earlier.net) : null };
              })
              .reverse()
              .map(({ t, earlier, change }) => (
                <tr
                  key={t.ym}
                  className={`border-b border-gray-50 ${t.ym === selected ? "bg-brand-50" : ""}`}
                >
                  <td className="td font-medium">
                    {shortMonth(t.ym, "numeric")}
                    {soFar(t.ym)}
                  </td>
                  <td className="td text-right tabular-nums">{money(t.admob)}</td>
                  <td className="td text-right tabular-nums">{money(t.inapp)}</td>
                  <td className="td text-right tabular-nums">{money(t.spend)}</td>
                  <td className="td text-right font-medium tabular-nums">{money(t.net)}</td>
                  <td
                    className={`td text-right tabular-nums ${
                      change === null ? "text-gray-400" : change < 0 ? "text-neg" : "text-pos"
                    }`}
                  >
                    {change === null ? "–" : `${change < 0 ? "▼" : "▲"} ${Math.abs(change).toFixed(1)}%`}
                    {change !== null && picked.length > 0 && earlier && (
                      <span className="block text-xs text-gray-400">vs {shortMonth(earlier.ym)}</span>
                    )}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
