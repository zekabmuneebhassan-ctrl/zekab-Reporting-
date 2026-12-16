"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveNetwork, saveApp, setDeleted } from "@/lib/actions";
import type { Network } from "@/lib/types";

interface AppLite {
  id: string;
  name: string;
  network_id: string;
  package_name: string | null;
  active: boolean;
}

export function NetworkManager({
  networks,
  apps,
}: {
  networks: Network[];
  apps: AppLite[];
}) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);

  const liveAccounts = networks.filter((n) => n.active);
  const deletedAccounts = networks.filter((n) => !n.active);
  const account = liveAccounts.find((n) => n.id === selected);
  const accountApps = apps.filter((a) => a.network_id === account?.id);
  const liveApps = accountApps.filter((a) => a.active);
  const deletedApps = accountApps.filter((a) => !a.active);

  async function submit(
    fn: (fd: FormData) => Promise<{ ok: boolean; error?: string }>,
    e: React.FormEvent<HTMLFormElement>,
  ) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const res = await fn(new FormData(formEl));
    setMsg(res.ok ? "Saved." : res.error ?? "Error");
    if (res.ok) {
      formEl.reset();
      router.refresh();
    }
  }

  async function toggle(
    kind: "account" | "app",
    id: string,
    name: string,
    deleted: boolean,
  ) {
    const what = kind === "account" ? "account" : "app";
    if (
      deleted &&
      !confirm(
        `Delete ${what} "${name}"?\n\nIt will no longer be used for new data. All old data stays in the reports, and you can restore it later.`,
      )
    ) {
      return;
    }
    setBusy(true);
    const res = await setDeleted(kind, id, deleted);
    setBusy(false);
    if (!res.ok) {
      setMsg(res.error ?? "Error");
      return;
    }
    setMsg(`${deleted ? "Deleted" : "Restored"} ${what} "${name}".`);
    if (kind === "account" && deleted) setSelected("");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      {/* Add account */}
      <div className="card p-4">
        <h2 className="mb-3 text-sm font-semibold text-gray-700">Add account</h2>
        <form
          onSubmit={(e) => submit(saveNetwork, e)}
          className="flex flex-wrap items-end gap-3"
        >
          <div>
            <label className="label">Name</label>
            <input name="name" required className="input w-56" placeholder="e.g. Keystone" />
          </div>
          <div>
            <label className="label">Platform</label>
            <select name="platform" className="input w-32" defaultValue="Android">
              <option>Android</option>
              <option>iOS</option>
            </select>
          </div>
          <input type="hidden" name="active" value="true" />
          <button className="btn-primary">Add account</button>
        </form>
      </div>

      {/* Add app */}
      <div className="card p-4">
        <h2 className="mb-3 text-sm font-semibold text-gray-700">Add app</h2>
        <form
          onSubmit={(e) => submit(saveApp, e)}
          className="flex flex-wrap items-end gap-3"
        >
          <div>
            <label className="label">Account</label>
            <select name="network_id" required className="input w-48">
              <option value="">Select…</option>
              {liveAccounts.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">App name</label>
            <input name="name" required className="input w-56" />
          </div>
          <div>
            <label className="label">Package name (optional)</label>
            <input name="package_name" className="input w-56" placeholder="com.studio.game" />
          </div>
          <input type="hidden" name="active" value="true" />
          <button className="btn-primary">Add app</button>
        </form>
      </div>

      {msg && <p className="text-sm text-gray-600">{msg}</p>}

      {/* Delete: pick an account, then act on it or on one of its apps */}
      <div className="card overflow-hidden">
        <div className="border-b border-gray-100 p-4">
          <h2 className="mb-1 text-sm font-semibold text-gray-700">
            Delete an app or account
          </h2>
          <p className="mb-3 text-xs text-gray-500">
            Deleting only affects new data from now on. Old data stays in all
            reports.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="label">Account</label>
              <select
                className="input w-64"
                value={account ? selected : ""}
                onChange={(e) => {
                  setSelected(e.target.value);
                  setMsg(null);
                }}
              >
                <option value="">Select an account…</option>
                {liveAccounts.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </div>
            {account && (
              <button
                className="btn-ghost text-neg"
                disabled={busy}
                onClick={() => toggle("account", account.id, account.name, true)}
              >
                Delete account “{account.name}”
              </button>
            )}
          </div>
        </div>

        {account && (
          <table className="min-w-full">
            <tbody>
              {liveApps.map((a) => (
                <tr key={a.id} className="border-b border-gray-50">
                  <td className="td">{a.name}</td>
                  <td className="td text-right">
                    <button
                      className="text-sm font-medium text-neg hover:underline disabled:opacity-50"
                      disabled={busy}
                      onClick={() => toggle("app", a.id, a.name, true)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
              {liveApps.length === 0 && (
                <tr>
                  <td className="td text-sm text-gray-400" colSpan={2}>
                    No apps in this account.
                  </td>
                </tr>
              )}
              {deletedApps.map((a) => (
                <tr key={a.id} className="border-b border-gray-50 bg-gray-50">
                  <td className="td text-gray-400">{a.name} (deleted)</td>
                  <td className="td text-right">
                    <button
                      className="text-sm font-medium text-brand-600 hover:underline disabled:opacity-50"
                      disabled={busy}
                      onClick={() => toggle("app", a.id, a.name, false)}
                    >
                      Restore
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {deletedAccounts.length > 0 && (
        <div className="card p-4">
          <h2 className="mb-3 text-sm font-semibold text-gray-700">Deleted accounts</h2>
          <ul className="space-y-2">
            {deletedAccounts.map((n) => (
              <li key={n.id} className="flex items-center justify-between text-sm">
                <span className="text-gray-500">{n.name}</span>
                <button
                  className="font-medium text-brand-600 hover:underline disabled:opacity-50"
                  disabled={busy}
                  onClick={() => toggle("account", n.id, n.name, false)}
                >
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
