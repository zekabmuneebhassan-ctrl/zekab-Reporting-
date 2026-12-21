"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveAppOrder, saveDailyMetric } from "@/lib/actions";
import { money, fmtDate, fmtTime, parseTime } from "@/lib/format";
import { setUnsaved, type UnsavedItem } from "@/lib/unsaved";

export interface EntryRow {
  app_id: string;
  app_name: string;
  network_name: string;
  network_id: string;
  canMove: boolean;
  admob_revenue: number;
  inapp_revenue: number;
  campaign_spend: number;
  installs: number | null;
  uninstalls: number | null;
  /** Engagement time as typed, "2:07"; empty when there is none. */
  engagement: string;
  exists: boolean;
}

type Vals = Pick<
  EntryRow,
  | "admob_revenue"
  | "inapp_revenue"
  | "campaign_spend"
  | "installs"
  | "uninstalls"
  | "engagement"
>;

const FIELDS: (keyof Vals)[] = [
  "admob_revenue",
  "inapp_revenue",
  "campaign_spend",
  "installs",
  "uninstalls",
  "engagement",
];

const COLUMN_NAMES: Record<keyof Vals, string> = {
  admob_revenue: "AdMob",
  inapp_revenue: "In-app",
  campaign_spend: "Spend",
  installs: "Installs",
  uninstalls: "Uninstalls",
  engagement: "Engagement time",
};

function valsOf(r: EntryRow): Vals {
  return {
    admob_revenue: r.admob_revenue,
    inapp_revenue: r.inapp_revenue,
    campaign_spend: r.campaign_spend,
    installs: r.installs,
    uninstalls: r.uninstalls,
    engagement: r.engagement,
  };
}

const shown = (v: string | number | null) => (v === null || v === "" ? "empty" : v);

function isDirty(a: Vals, b: Vals): boolean {
  return FIELDS.some((f) => (a[f] ?? null) !== (b[f] ?? null));
}

export function EntryGrid({ date, rows }: { date: string; rows: EntryRow[] }) {
  const router = useRouter();
  const [state, setState] = useState<EntryRow[]>(rows);
  // Baseline = last-saved values, keyed by app. Anything differing is "unsaved".
  const [baseline, setBaseline] = useState<Record<string, Vals>>(() =>
    Object.fromEntries(rows.map((r) => [r.app_id, valsOf(r)])),
  );
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [flash, setFlash] = useState<string | null>(null);
  // Why rows were not saved. Shown until something is changed.
  const [error, setError] = useState<string | null>(null);

  // While arranging, the order from before is kept so Cancel can restore it.
  const [orderBefore, setOrderBefore] = useState<string[] | null>(null);
  const arranging = orderBefore !== null;
  const [moved, setMoved] = useState<Set<string>>(new Set());
  const [savingOrder, setSavingOrder] = useState(false);
  const [orderNote, setOrderNote] = useState<{ ok: boolean; text: string } | null>(null);

  // The row being dragged, and the last press, used to spot a double-click.
  const [dragId, setDragId] = useState<string | null>(null);
  const lastPress = useRef({ id: "", at: 0 });
  const stateRef = useRef(state);
  stateRef.current = state;

  function startArranging() {
    setOrderBefore(state.map((r) => r.app_id));
    setMoved(new Set());
    setOrderNote(null);
  }

  /** Double-click (or double-tap) an app name and keep holding to pick it up. */
  function press(e: React.PointerEvent, row: EntryRow) {
    if (!row.canMove || savingOrder || e.button !== 0) return;
    const again =
      lastPress.current.id === row.app_id && e.timeStamp - lastPress.current.at < 500;
    lastPress.current = { id: row.app_id, at: e.timeStamp };
    if (!again) return;
    e.preventDefault(); // stop the double-click from selecting the text
    setDragId(row.app_id);
  }

  useEffect(() => {
    if (!dragId) return;
    let y: number | null = null;

    // Takes the place of whichever app of the same account is under the pointer.
    function move(e: PointerEvent) {
      y = e.clientY;
      const over = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest("tr[data-app]")
        ?.getAttribute("data-app");
      const now = stateRef.current;
      const from = now.findIndex((r) => r.app_id === dragId);
      const to = now.findIndex((r) => r.app_id === over);
      if (from < 0 || to < 0 || from === to) return;
      if (now[from].network_id !== now[to].network_id) return;

      const next = [...now];
      next.splice(to, 0, ...next.splice(from, 1));
      stateRef.current = next;
      setState(next);
      setOrderBefore((before) => before ?? now.map((r) => r.app_id));
      setMoved((m) => new Set(m).add(now[from].network_id));
      setOrderNote(null);
    }
    const drop = () => setDragId(null);
    const noScroll = (e: TouchEvent) => e.preventDefault();
    // Scrolls the page while the app is held near the top or bottom edge.
    const scroller = window.setInterval(() => {
      if (y === null) return;
      if (y < 80) window.scrollBy(0, -12);
      else if (y > window.innerHeight - 100) window.scrollBy(0, 12);
    }, 30);

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", drop);
    window.addEventListener("touchmove", noScroll, { passive: false });
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
    return () => {
      window.clearInterval(scroller);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", drop);
      window.removeEventListener("touchmove", noScroll);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [dragId]);

  function cancelArranging() {
    const before = orderBefore!;
    setState((s) => [...s].sort((a, b) => before.indexOf(a.app_id) - before.indexOf(b.app_id)));
    setOrderBefore(null);
  }

  async function saveOrder(): Promise<boolean> {
    setSavingOrder(true);
    const changes = Object.fromEntries(
      [...moved].map((id) => [
        id,
        state.filter((r) => r.network_id === id).map((r) => r.app_id),
      ]),
    );
    const res = moved.size > 0 ? await saveAppOrder(changes) : { ok: true };
    setSavingOrder(false);
    if (res.ok) {
      setOrderBefore(null);
      setOrderNote({ ok: true, text: "Order saved." });
    } else {
      setOrderNote({ ok: false, text: ("error" in res && res.error) || "Could not save." });
    }
    return res.ok;
  }

  const dirtyIdx = useMemo(
    () =>
      state
        .map((r, i) => (isDirty(valsOf(r), baseline[r.app_id]) ? i : -1))
        .filter((i) => i >= 0),
    [state, baseline],
  );

  function update(i: number, patch: Partial<EntryRow>) {
    setState((s) => s.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
    setFlash(null);
    setError(null);
  }

  async function saveAll(): Promise<boolean> {
    if (dirtyIdx.length === 0) return true;
    setSaving(true);
    setProgress({ done: 0, total: dirtyIdx.length });
    const savedIds: string[] = [];
    const failures: string[] = [];
    setError(null);

    for (const i of dirtyIdx) {
      const r = state[i];
      const fd = new FormData();
      fd.set("app_id", r.app_id);
      fd.set("date", date);
      fd.set("admob_revenue", String(r.admob_revenue ?? 0));
      fd.set("inapp_revenue", String(r.inapp_revenue ?? 0));
      fd.set("campaign_spend", String(r.campaign_spend ?? 0));
      if (r.installs != null) fd.set("installs", String(r.installs));
      if (r.uninstalls != null) fd.set("uninstalls", String(r.uninstalls));
      fd.set("engagement", r.engagement);

      const res = await saveDailyMetric(fd);
      if (res.ok) savedIds.push(r.app_id);
      else failures.push(`${r.app_name}: ${res.error ?? "could not save"}`);
      setProgress((p) => ({ ...p, done: p.done + 1 }));
    }

    // Advance baseline for everything that saved -> those rows are clean again.
    // A saved time is shown the standard way, so "2.07" becomes "2:07".
    const tidy = (text: string) => fmtTime(parseTime(text));
    setBaseline((b) => {
      const next = { ...b };
      for (const r of state)
        if (savedIds.includes(r.app_id))
          next[r.app_id] = { ...valsOf(r), engagement: tidy(r.engagement) };
      return next;
    });
    setState((s) =>
      s.map((r) =>
        savedIds.includes(r.app_id)
          ? { ...r, engagement: tidy(r.engagement), exists: true }
          : r,
      ),
    );
    setSaving(false);
    if (failures.length === 0) {
      setFlash(`Saved ${savedIds.length} ${savedIds.length === 1 ? "app" : "apps"}.`);
    } else {
      const more = failures.length > 1 ? ` (and ${failures.length - 1} more)` : "";
      setError(`Not saved. ${failures[0]}${more}`);
    }
    router.refresh();
    return failures.length === 0;
  }

  // Tell the sign-out / leave notice what is unsaved and where.
  const actions = useRef({ saveAll, saveOrder });
  actions.current = { saveAll, saveOrder };

  useEffect(() => {
    const items: UnsavedItem[] = dirtyIdx.map((i) => {
      const r = state[i];
      const old = baseline[r.app_id];
      const changed = FIELDS.filter((f) => (r[f] ?? null) !== (old[f] ?? null));
      return {
        key: r.app_id,
        account: r.network_name,
        app: r.app_name,
        text: changed
          .map((f) => `${COLUMN_NAMES[f]}: ${shown(old[f])} → ${shown(r[f])}`)
          .join(", "),
        find: `tr[data-app="${r.app_id}"] input[data-field="${changed[0]}"]`,
      };
    });
    const orderChanged = orderBefore !== null && moved.size > 0;
    if (orderChanged) {
      for (const id of moved) {
        items.push({
          key: `order-${id}`,
          account: state.find((r) => r.network_id === id)?.network_name ?? "",
          text: "New order of apps (not saved)",
        });
      }
    }
    setUnsaved(
      items.length === 0
        ? null
        : {
            title: `Data entry, ${fmtDate(date)}`,
            items,
            save: async () => {
              const figures = await actions.current.saveAll();
              const order = orderChanged ? await actions.current.saveOrder() : true;
              return figures && order;
            },
          },
    );
  }, [state, baseline, dirtyIdx, orderBefore, moved, date]);

  useEffect(() => () => setUnsaved(null), []);

  function discard() {
    setState((s) => s.map((r) => ({ ...r, ...baseline[r.app_id] })));
    setFlash(null);
    setError(null);
  }

  // Group rows by network (category), preserving index into `state`.
  const groups = useMemo(() => {
    const g: { name: string; indices: number[] }[] = [];
    state.forEach((r, i) => {
      let grp = g.find((x) => x.name === r.network_name);
      if (!grp) g.push((grp = { name: r.network_name, indices: [] }));
      grp.indices.push(i);
    });
    return g;
  }, [state]);

  return (
    <div className="pb-24">
      <div className="mb-2 flex flex-wrap items-center justify-end gap-2">
        {orderNote && (
          <span className={`text-sm ${orderNote.ok ? "text-pos" : "text-neg"}`}>{orderNote.text}</span>
        )}
        {arranging ? (
          <>
            <span className="text-sm text-gray-500">Double-click an app, hold and drag it.</span>
            <button className="btn-ghost text-xs" onClick={cancelArranging} disabled={savingOrder}>
              Cancel
            </button>
            <button className="btn-primary text-xs" onClick={saveOrder} disabled={savingOrder}>
              {savingOrder ? "Saving…" : "Save order"}
            </button>
          </>
        ) : (
          rows.some((r) => r.canMove) && (
            <button className="btn-ghost text-xs" onClick={startArranging}>
              ↕ Arrange apps
            </button>
          )
        )}
      </div>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="sticky top-0 z-10 bg-gray-50">
                <th className="th sticky left-0 z-20 bg-gray-50">App</th>
                <NumTh>AdMob $</NumTh>
                <NumTh>In-app $</NumTh>
                <NumTh>Spend $</NumTh>
                <NumTh>Installs</NumTh>
                <NumTh>Uninstalls</NumTh>
                <NumTh>Engagement</NumTh>
                <NumTh>Net</NumTh>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => {
                const sub = group.indices.reduce(
                  (a, i) => {
                    const r = state[i];
                    a.net +=
                      (Number(r.admob_revenue) || 0) +
                      (Number(r.inapp_revenue) || 0) -
                      (Number(r.campaign_spend) || 0);
                    return a;
                  },
                  { net: 0 },
                );
                const edited = group.indices.filter((i) =>
                  isDirty(valsOf(state[i]), baseline[state[i].app_id]),
                ).length;
                return (
                  <Fragment key={group.name}>
                    <tr>
                      <td
                        colSpan={7}
                        className="sticky left-0 bg-gray-900 px-4 py-2 text-sm font-semibold text-white"
                      >
                        {group.name}
                        <span className="ml-2 text-xs font-normal text-gray-400">
                          {group.indices.length} apps
                        </span>
                        {edited > 0 && (
                          <span className="ml-2 rounded-full bg-amber-400/90 px-2 py-0.5 text-[10px] font-medium text-gray-900">
                            {edited} edited
                          </span>
                        )}
                      </td>
                      <td className="bg-gray-900 px-3 py-2 text-right text-sm font-semibold text-white">
                        {money(sub.net)}
                      </td>
                    </tr>
                    {group.indices.map((i) => {
                      const r = state[i];
                      const dirty = isDirty(valsOf(r), baseline[r.app_id]);
                      const net =
                        (Number(r.admob_revenue) || 0) +
                        (Number(r.inapp_revenue) || 0) -
                        (Number(r.campaign_spend) || 0);
                      return (
                        <tr
                          key={r.app_id}
                          data-app={r.app_id}
                          className={`group border-b border-gray-100 ${
                            dragId === r.app_id
                              ? "bg-brand-100"
                              : dirty
                                ? "bg-amber-50/60"
                                : "hover:bg-brand-50/40"
                          }`}
                        >
                          <td
                            onPointerDown={(e) => press(e, r)}
                            title={r.canMove ? "Double-click, hold and drag to move" : undefined}
                            className={`td sticky left-0 max-w-[220px] touch-manipulation truncate bg-white pl-6 font-medium group-hover:bg-brand-50/40 ${
                              dirty ? "!bg-amber-50/60" : ""
                            } ${r.canMove ? (arranging ? "cursor-grab select-none" : "cursor-pointer select-none") : ""} ${
                              dragId === r.app_id ? "!cursor-grabbing !bg-brand-100" : ""
                            }`}
                          >
                            <span
                              className={`mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle ${
                                dirty ? "bg-amber-500" : "bg-transparent"
                              }`}
                            />
                            {arranging && r.canMove && (
                              <span aria-hidden className="mr-2 text-gray-400">⠿</span>
                            )}
                            {r.app_name}
                            {!r.exists && (
                              <span className="ml-2 rounded bg-gray-100 px-1 text-[10px] text-gray-500">
                                no entry
                              </span>
                            )}
                          </td>
                          <NumCell field="admob_revenue" v={r.admob_revenue} money onChange={(v) => update(i, { admob_revenue: v ?? 0 })} />
                          <NumCell field="inapp_revenue" v={r.inapp_revenue} money onChange={(v) => update(i, { inapp_revenue: v ?? 0 })} />
                          <NumCell field="campaign_spend" v={r.campaign_spend} money onChange={(v) => update(i, { campaign_spend: v ?? 0 })} />
                          <NumCell field="installs" v={r.installs} onChange={(v) => update(i, { installs: v })} />
                          <NumCell field="uninstalls" v={r.uninstalls} onChange={(v) => update(i, { uninstalls: v })} />
                          <TimeCell v={r.engagement} onChange={(v) => update(i, { engagement: v })} />
                          <td
                            className={`td text-right font-semibold ${
                              net < 0 ? "text-neg" : "text-gray-900"
                            }`}
                          >
                            {net.toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Single sticky action bar */}
      <div className="fixed bottom-0 left-60 right-0 z-30 border-t border-gray-200 bg-white/95 px-6 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="text-sm text-gray-600">
            {saving ? (
              <span>
                Saving… {progress.done}/{progress.total}
              </span>
            ) : error ? (
              <span className="font-medium text-neg">{error}</span>
            ) : dirtyIdx.length > 0 ? (
              <span className="font-medium text-amber-700">
                {dirtyIdx.length} unsaved {dirtyIdx.length === 1 ? "change" : "changes"}
              </span>
            ) : flash ? (
              <span className="font-medium text-pos">{flash}</span>
            ) : (
              <span className="text-gray-400">No unsaved changes</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              className="btn-ghost"
              onClick={discard}
              disabled={saving || dirtyIdx.length === 0}
            >
              Discard
            </button>
            <button
              className="btn-primary min-w-[140px]"
              onClick={saveAll}
              disabled={saving || dirtyIdx.length === 0}
            >
              {saving
                ? "Saving…"
                : dirtyIdx.length > 0
                  ? `Save ${dirtyIdx.length} ${dirtyIdx.length === 1 ? "change" : "changes"}`
                  : "Save all changes"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function NumTh({ children }: { children: React.ReactNode }) {
  return <th className="th text-right">{children}</th>;
}

/** Enter goes to the same column of the next app; Shift+Enter goes back. */
function moveDown(e: React.KeyboardEvent<HTMLInputElement>) {
  if (e.key !== "Enter") return;
  e.preventDefault();
  const column = Array.from(
    document.querySelectorAll<HTMLInputElement>(`input[data-field="${e.currentTarget.dataset.field}"]`),
  );
  const next = column[column.indexOf(e.currentTarget) + (e.shiftKey ? -1 : 1)];
  if (!next) return;
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest" }); // keeps it clear of the Save bar
  next.select(); // so typing replaces the old figure
}

const CELL =
  "scroll-mb-24 scroll-mt-16 w-24 rounded-md border bg-transparent px-2 py-1.5 text-right tabular-nums outline-none focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-500/20";

/** Minutes and seconds, for example 2:07. */
function TimeCell({ v, onChange }: { v: string; onChange: (v: string) => void }) {
  const wrong = parseTime(v) === undefined;
  return (
    <td className="td p-1 text-right">
      <input
        type="text"
        inputMode="decimal"
        enterKeyHint="next"
        data-field="engagement"
        aria-label="Engagement time in minutes and seconds"
        aria-invalid={wrong}
        title={wrong ? "Type minutes and seconds, for example 2:07" : undefined}
        onKeyDown={moveDown}
        className={`${CELL} ${wrong ? "border-neg" : "border-transparent hover:border-gray-200"}`}
        value={v}
        placeholder="m:ss"
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          const seconds = parseTime(v);
          if (typeof seconds === "number") onChange(fmtTime(seconds));
        }}
      />
    </td>
  );
}

function NumCell({
  field,
  v,
  onChange,
  money,
}: {
  field: keyof Vals;
  v: number | null | undefined;
  onChange: (v: number | null) => void;
  money?: boolean;
}) {
  return (
    <td className="td p-1 text-right">
      <input
        type="number"
        step={money ? "0.01" : "1"}
        inputMode="decimal"
        enterKeyHint="next"
        data-field={field}
        onKeyDown={moveDown}
        className="scroll-mb-24 scroll-mt-16 w-24 rounded-md border border-transparent bg-transparent px-2 py-1.5 text-right tabular-nums outline-none hover:border-gray-200 focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-500/20"
        value={v ?? ""}
        placeholder={money ? "0.00" : "—"}
        onChange={(e) =>
          onChange(e.target.value === "" ? null : Number(e.target.value))
        }
      />
    </td>
  );
}
