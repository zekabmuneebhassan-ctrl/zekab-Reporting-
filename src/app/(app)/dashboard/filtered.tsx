import { getMetricsRange } from "@/lib/queries";
import { sum, byNetwork, byApp, byDate, byDay, round, type Totals } from "@/lib/aggregate";
import { fmtDate, fmtTime, money, int, pctChange } from "@/lib/format";
import { PageHeader, StatCard, MoneyCell, EmptyState } from "@/components/ui";
import { TrendChart, NetworkBarChart } from "@/components/charts";
import type { App, Network } from "@/lib/types";

/** Moves a YYYY-MM-DD date by whole days. */
function addDays(d: string, days: number): string {
  const dt = new Date(`${d}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** The dashboard for a chosen duration, for everything, one account or one app. */
export async function FilteredDashboard({
  filterBar,
  from,
  to,
  account,
  app,
}: {
  filterBar: React.ReactNode;
  from: string;
  to: string;
  account?: Network;
  app?: App;
}) {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  const beforeTo = addDays(from, -1);
  const beforeFrom = addDays(from, -days);
  const only = app ? { appId: app.id } : { networkId: account?.id };

  const [rows, before] = await Promise.all([
    getMetricsRange(from, to, only),
    getMetricsRange(beforeFrom, beforeTo, only),
  ]);

  const t = sum(rows);
  const b = sum(before);
  const what = app?.name ?? account?.name ?? "All accounts";
  const period = days === 1 ? fmtDate(from) : `${fmtDate(from)} – ${fmtDate(to)} (${days} days)`;

  const card = (
    label: string,
    key: "admob" | "inapp" | "spend" | "net",
    accent?: "pos" | "neg" | "slate",
  ) => (
    <StatCard
      label={label}
      value={money(t[key])}
      delta={before.length ? pctChange(t[key], b[key]) : null}
      accent={accent}
      sub={
        !before.length
          ? "Nothing earlier to compare with"
          : days === 1
            ? `Day before (${fmtDate(beforeTo)}): ${money(b[key])}`
            : `Previous ${days} days (${fmtDate(beforeFrom)} – ${fmtDate(beforeTo)}): ${money(b[key])}`
      }
    />
  );

  const accountOf = new Map(rows.map((r) => [r.app_id, r.network_name]));
  const moneyCells = (x: Totals) => (
    <>
      <td className="td text-right"><MoneyCell v={x.admob} /></td>
      <td className="td text-right"><MoneyCell v={x.inapp} /></td>
      <td className="td text-right"><MoneyCell v={x.spend} /></td>
      <td className="td text-right font-medium"><MoneyCell v={x.net} /></td>
    </>
  );
  const moneyHeads = (
    <>
      <th className="th text-right">AdMob</th>
      <th className="th text-right">In-app</th>
      <th className="th text-right">Spend</th>
      <th className="th text-right">Net</th>
    </>
  );
  // Installs and uninstalls belong to each app, so only the app tables have them.
  const installsHead = (
    <>
      <th className="th text-right">Installs</th>
      <th className="th text-right">Uninstalls</th>
    </>
  );
  const table = (
    title: string,
    head: React.ReactNode,
    body: React.ReactNode,
    foot: React.ReactNode,
    extraHead?: React.ReactNode,
    extraFoot?: React.ReactNode,
  ) => (
    <div className="card mt-4 overflow-x-auto">
      <div className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-gray-700">
        {title}
      </div>
      <table className="min-w-full">
        <thead className="border-b border-gray-100">
          <tr>
            {head}
            {moneyHeads}
            {extraHead}
          </tr>
        </thead>
        <tbody>{body}</tbody>
        <tfoot>
          <tr className="bg-gray-50 font-semibold">
            {foot}
            {moneyCells(t)}
            {extraFoot}
          </tr>
        </tfoot>
      </table>
    </div>
  );

  const showAccountChart = !account && !app;

  return (
    <div>
      <PageHeader title="Daily dashboard" subtitle={`Filtered: ${what} · ${period}`} />
      {filterBar}

      {rows.length === 0 ? (
        <EmptyState message={`No data for ${what} in this duration.`} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {card("AdMob revenue", "admob")}
            {card("In-app revenue", "inapp", "slate")}
            {card("Campaign spend", "spend", "neg")}
            {card("Net profit", "net", t.net < 0 ? "neg" : "pos")}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className={`card p-4 ${showAccountChart ? "lg:col-span-2" : "lg:col-span-3"}`}>
              <h2 className="mb-2 text-sm font-semibold text-gray-700">Daily trend</h2>
              <TrendChart data={byDate(rows)} />
            </div>
            {showAccountChart && (
              <div className="card p-4">
                <h2 className="mb-2 text-sm font-semibold text-gray-700">Net by account</h2>
                <NetworkBarChart
                  data={byNetwork(rows).map((n) => ({ name: n.label, net: round(n.totals.net) }))}
                />
              </div>
            )}
          </div>

          {app ? (
            table(
              `By date — ${app.name}`,
              <th className="th">Date</th>,
              byDay(rows)
                .reverse()
                .map((d) => (
                  <tr key={d.key} className="border-b border-gray-50">
                    <td className="td font-medium">{fmtDate(d.key)}</td>
                    {moneyCells(d.totals)}
                    <td className="td text-right">{int(d.totals.installs)}</td>
                    <td className="td text-right">{int(d.totals.uninstalls)}</td>
                    <td className="td text-right tabular-nums">
                      {fmtTime(rows.find((r) => r.date === d.key)?.active_users) || "–"}
                    </td>
                  </tr>
                )),
              <td className="td">Total</td>,
              <>
                {installsHead}
                <th className="th text-right">Engagement</th>
              </>,
              <>
                <td className="td text-right">{int(t.installs)}</td>
                <td className="td text-right">{int(t.uninstalls)}</td>
                <td className="td" />
              </>,
            )
          ) : (
            <>
              {table(
                "By account",
                <th className="th">Account</th>,
                byNetwork(rows).map((n) => (
                  <tr key={n.key} className="border-b border-gray-50">
                    <td className="td font-medium">{n.label}</td>
                    {moneyCells(n.totals)}
                  </tr>
                )),
                <td className="td">Grand total</td>,
              )}
              {table(
                "By app",
                <>
                  <th className="th">App</th>
                  <th className="th">Account</th>
                </>,
                byApp(rows).map((a) => (
                  <tr key={a.key} className="border-b border-gray-50">
                    <td className="td font-medium">{a.label}</td>
                    <td className="td text-gray-500">{accountOf.get(a.key)}</td>
                    {moneyCells(a.totals)}
                    <td className="td text-right">{int(a.totals.installs)}</td>
                    <td className="td text-right">{int(a.totals.uninstalls)}</td>
                  </tr>
                )),
                <td className="td" colSpan={2}>Grand total</td>,
                installsHead,
                <td className="td" colSpan={2} />,
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
