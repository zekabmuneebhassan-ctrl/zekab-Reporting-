"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { fmtDate } from "@/lib/format";
import type { App, Network } from "@/lib/types";

/** Account, app and duration filter for the daily dashboard. The choice lives in the address. */
export function DashboardFilter(props: {
  accounts: Network[];
  apps: App[];
  account: string;
  app: string;
  from: string;
  to: string;
  min?: string;
  max?: string;
  filtered: boolean;
  /** The single day that was on screen, so clearing the filter returns to it. */
  date?: string;
}) {
  const router = useRouter();
  const [account, setAccount] = useState(props.account);
  const [app, setApp] = useState(props.app);
  const [from, setFrom] = useState(props.from);
  const [to, setTo] = useState(props.to);
  const day = props.date ? `date=${props.date}` : "";

  const label = (x: { name: string; active: boolean }) =>
    x.active ? x.name : `${x.name} (deleted)`;
  const groups = props.accounts
    .filter((a) => !account || a.id === account)
    .map((a) => ({ account: a, apps: props.apps.filter((x) => x.network_id === a.id) }))
    .filter((g) => g.apps.length > 0);

  function apply(e: React.FormEvent) {
    e.preventDefault();
    const next = new URLSearchParams({ from, to });
    if (account) next.set("account", account);
    if (app) next.set("app", app);
    if (props.date) next.set("date", props.date);
    router.push(`/dashboard?${next}`);
  }

  return (
    <form onSubmit={apply} className="card mb-4 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="label">Account</span>
          <select
            className="input w-48"
            value={account}
            onChange={(e) => {
              const id = e.target.value;
              setAccount(id);
              if (id && props.apps.find((x) => x.id === app)?.network_id !== id) setApp("");
            }}
          >
            <option value="">All accounts</option>
            {props.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {label(a)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">App</span>
          <select className="input w-64" value={app} onChange={(e) => setApp(e.target.value)}>
            <option value="">All apps</option>
            {groups.map((g) => (
              <optgroup key={g.account.id} label={label(g.account)}>
                {g.apps.map((x) => (
                  <option key={x.id} value={x.id}>
                    {label(x)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">From</span>
          <input
            type="date"
            required
            className="input w-auto"
            value={from}
            min={props.min}
            max={props.max}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="label">To</span>
          <input
            type="date"
            required
            className="input w-auto"
            value={to}
            min={props.min}
            max={props.max}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <button type="submit" className="btn-primary">
          Apply filter
        </button>
        {props.filtered && (
          <button
            type="button"
            className="btn-ghost"
            onClick={() => router.push(day ? `/dashboard?${day}` : "/dashboard")}
          >
            Clear filter
          </button>
        )}
      </div>
      {props.min && props.max && (
        <p className="mt-2 text-xs text-gray-400">
          Data is available from {fmtDate(props.min)} to {fmtDate(props.max)}.
        </p>
      )}
    </form>
  );
}
