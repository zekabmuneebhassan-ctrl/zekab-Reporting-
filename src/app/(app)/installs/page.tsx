import { requireUser } from "@/lib/auth";
import { getMetricsRange, getAvailableMonths, getApps, getNetworks } from "@/lib/queries";
import { int, isoDate, monthLabel } from "@/lib/format";
import { PageHeader, EmptyState } from "@/components/ui";
import { MonthPicker } from "@/components/date-picker";

export const dynamic = "force-dynamic";

/** Installs on their own: every app, every day of a month. Accounts are never added up. */
export default async function InstallsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const query = await searchParams;
  await requireUser();
  const [months, accounts, apps] = await Promise.all([
    getAvailableMonths(),
    getNetworks(),
    getApps(),
  ]);
  const ym = /^\d{4}-\d{2}$/.test(query.month ?? "")
    ? query.month!
    : months[0] ?? isoDate(new Date()).slice(0, 7);
  const [year, month] = ym.split("-").map(Number);
  const rows = await getMetricsRange(`${ym}-01`, isoDate(new Date(year, month, 0)));

  // app -> date -> installs
  const byApp = new Map<string, Map<string, number>>();
  const dayTotal = new Map<string, number>();
  let all = 0;
  for (const r of rows) {
    if (r.installs === null) continue;
    let days = byApp.get(r.app_id);
    if (!days) byApp.set(r.app_id, (days = new Map()));
    days.set(r.date, r.installs);
    dayTotal.set(r.date, (dayTotal.get(r.date) ?? 0) + r.installs);
    all += r.installs;
  }
  // Newest day first, like the other reports.
  const dates = [...new Set(rows.map((r) => r.date))].sort().reverse();

  // Deleted apps stay listed for the months they have installs in.
  const groups = accounts
    .map((a) => ({
      account: a,
      apps: apps.filter(
        (x) => x.network_id === a.id && (byApp.has(x.id) || (x.active && a.active)),
      ),
    }))
    .filter((g) => g.apps.length > 0);

  const cell = "td border-b border-gray-50 text-right tabular-nums";
  const foot = "td sticky bottom-0 border-t border-gray-300 bg-gray-100 text-right tabular-nums";
  const num = (v: number | undefined) =>
    v === undefined ? <span className="text-gray-300">–</span> : int(v);

  return (
    <div>
      <PageHeader title="Installs report" subtitle={`${monthLabel(ym)} · installs for each app, day by day`}>
        <MonthPicker value={ym} options={months} />
      </PageHeader>

      {byApp.size === 0 && (
        <p className="mb-3 text-sm text-gray-500">
          No installs have been entered for {monthLabel(ym)} yet. Add them on Data entry.
        </p>
      )}

      {dates.length === 0 ? (
        <EmptyState message={`No data for ${monthLabel(ym)}.`} />
      ) : (
        <div className="card max-h-[75vh] overflow-auto">
          <table className="min-w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:border-b [&>th]:border-gray-200 [&>th]:bg-white">
                <th className="th left-0 z-20">App</th>
                <th className="th z-10 whitespace-nowrap text-right">Month total</th>
                {dates.map((d) => (
                  <th key={d} className="th z-10 whitespace-nowrap text-right">
                    {d.slice(5)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <AccountRows key={g.account.id} name={g.account.name} span={dates.length + 1}>
                  {g.apps.map((x) => {
                    const days = byApp.get(x.id);
                    const total = days && [...days.values()].reduce((a, b) => a + b, 0);
                    return (
                      <tr key={x.id}>
                        <td
                          title={x.name}
                          className="td sticky left-0 max-w-[220px] truncate border-b border-gray-50 bg-white pl-5 font-medium"
                        >
                          {x.name}
                        </td>
                        <td className={`${cell} bg-gray-50 font-semibold`}>{num(total)}</td>
                        {dates.map((d) => (
                          <td key={d} className={cell}>
                            {num(days?.get(d))}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </AccountRows>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td className="td sticky bottom-0 left-0 z-20 border-t border-gray-300 bg-gray-100">
                  All apps
                </td>
                <td className={foot}>{num(byApp.size ? all : undefined)}</td>
                {dates.map((d) => (
                  <td key={d} className={foot}>
                    {num(dayTotal.get(d))}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

/** A heading row naming the account, with no figures of its own. */
function AccountRows({
  name,
  span,
  children,
}: {
  name: string;
  span: number;
  children: React.ReactNode;
}) {
  return (
    <>
      <tr>
        <td className="sticky left-0 bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white">
          {name}
        </td>
        <td colSpan={span} className="bg-gray-900" />
      </tr>
      {children}
    </>
  );
}
