"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getUnsaved, setAsk, setUnsaved, type Leaving, type UnsavedItem } from "@/lib/unsaved";

/** The "you have unsaved changes" notice. */
export function UnsavedGuard() {
  const router = useRouter();
  const [pending, setPending] = useState<{ proceed: () => void; leaving: Leaving } | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const open = (proceed: () => void, leaving: Leaving) => {
      setFailed(false);
      setPending({ proceed, leaving });
    };
    setAsk(open);

    // Menu links: catch the click before the page changes.
    function onClick(e: MouseEvent) {
      if (!getUnsaved() || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const to = link.pathname + link.search;
      if (link.origin !== location.origin || to === location.pathname + location.search) return;
      e.preventDefault();
      open(() => router.push(to), "leave");
    }
    // Closing or refreshing: browsers only allow their own short warning here.
    function onUnload(e: BeforeUnloadEvent) {
      if (!getUnsaved()) return;
      e.preventDefault();
      e.returnValue = "";
    }
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      setAsk(null);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [router]);

  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !saving && setPending(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, saving]);

  const unsaved = getUnsaved();
  if (!pending || !unsaved) return null;
  const signingOut = pending.leaving === "sign out";

  function go() {
    const { proceed } = pending!;
    setUnsaved(null);
    setPending(null);
    proceed();
  }

  async function saveThenGo() {
    setSaving(true);
    setFailed(false);
    let ok = false;
    try {
      ok = await unsaved!.save();
    } catch {
      ok = false;
    }
    setSaving(false);
    if (ok) go();
    else setFailed(true);
  }

  function show(item: UnsavedItem) {
    setPending(null);
    const box = document.querySelector<HTMLInputElement>(item.find!);
    if (!box) return;
    box.scrollIntoView({ block: "center" });
    box.focus({ preventScroll: true });
    box.select();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="unsaved-title" className="card flex max-h-[85vh] w-full max-w-lg flex-col p-5">
        <h2 id="unsaved-title" className="text-base font-semibold text-gray-900">
          You have changes that are not saved
        </h2>
        <p className="mt-1 text-sm text-gray-600">Do you want to save them?</p>
        <div className="mt-3 text-xs font-medium uppercase tracking-wide text-gray-500">
          Where: {unsaved.title}
        </div>
        <ul className="mt-1 min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-100">
          {unsaved.items.map((item) => (
            <li key={item.key} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0 text-sm">
                <div className="font-medium text-gray-900">
                  {item.account}
                  {item.app ? ` › ${item.app}` : ""}
                </div>
                <div className="text-xs text-gray-500">{item.text}</div>
              </div>
              {item.find && (
                <button className="btn-ghost shrink-0 text-xs" onClick={() => show(item)} disabled={saving}>
                  Show
                </button>
              )}
            </li>
          ))}
        </ul>
        {failed && (
          <p className="mt-2 text-sm text-neg">Some changes could not be saved. Nothing was thrown away.</p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button className="btn-ghost" onClick={() => setPending(null)} disabled={saving} autoFocus>
            Stay here
          </button>
          <button className="btn-ghost text-neg" onClick={go} disabled={saving}>
            {signingOut ? "Sign out without saving" : "Continue without saving"}
          </button>
          <button className="btn-primary" onClick={saveThenGo} disabled={saving}>
            {saving ? "Saving…" : signingOut ? "Save and sign out" : "Save and continue"}
          </button>
        </div>
      </div>
    </div>
  );
}
