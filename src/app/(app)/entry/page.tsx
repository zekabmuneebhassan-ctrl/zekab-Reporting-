import { requireRole } from "@/lib/auth";
import { getAppOrder } from "@/lib/branding";
import { getApps, getNetworks, getMetricsForDate } from "@/lib/queries";
import { lastEntryDate, fmtDate, fmtTime } from "@/lib/format";
import { PageHeader, EmptyState } from "@/components/ui";
import { DatePicker } from "@/components/date-picker";
import { EntryGrid, type EntryRow } from "./grid";

export const dynamic = "force-dynamic";

export default async function EntryPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const query = await searchParams;
  const user = await requireRole(["admin", "editor"]);
  // Editors limited to some accounts can only arrange those.
  const scope = user.role === "editor" ? user.networkScope ?? [] : [];
  const last = lastEntryDate();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(query.date ?? "")
    ? query.date!
    : last;
  const open = date <= last;

  const [apps, networks, existing, order] = await Promise.all([
    getApps(),
    getNetworks(),
    getMetricsForDate(date),
    getAppOrder().catch(() => ({}) as Record<string, string[]>),
  ]);
  // Apps without a chosen place (new ones) come last, alphabetically.
  const place = (accountId: string, appId: string) => {
    const i = order[accountId]?.indexOf(appId) ?? -1;
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };

  const networkName = new Map(networks.map((n) => [n.id, n.name]));
  const byApp = new Map(existing.map((m) => [m.app_id, m]));

  const liveAccounts = new Set(networks.filter((n) => n.active).map((n) => n.id));

  // Deleted apps drop out from now on, but dates that already have their data
  // still show it, so old entries stay visible and editable.
  const rows: EntryRow[] = apps
    .filter((a) => (a.active && liveAccounts.has(a.network_id)) || byApp.has(a.id))
    .map((a) => {
      const m = byApp.get(a.id);
      return {
        app_id: a.id,
        app_name: a.name,
        network_name: networkName.get(a.network_id) ?? "",
        network_id: a.network_id,
        canMove: scope.length === 0 || scope.includes(a.network_id),
        admob_revenue: m?.admob_revenue ?? 0,
        inapp_revenue: m?.inapp_revenue ?? 0,
        campaign_spend: m?.campaign_spend ?? 0,
        installs: m?.installs ?? null,
        uninstalls: m?.uninstalls ?? null,
        engagement: fmtTime(m?.active_users),
        exists: !!m,
      };
    })
    .sort(
      (a, b) =>
        a.network_name.localeCompare(b.network_name) ||
        place(a.network_id, a.app_id) - place(b.network_id, b.app_id) ||
        a.app_name.localeCompare(b.app_name),
    );

  return (
    <div>
      <PageHeader
        title="Data entry"
        subtitle={
          open
            ? `Type figures inline, then Save — ${fmtDate(date)}`
            : "Only earlier dates can be added or edited"
        }
      >
        <DatePicker value={date} max={last} />
      </PageHeader>
      {open ? (
        <EntryGrid key={date} date={date} rows={rows} />
      ) : (
        <EmptyState
          message={`${fmtDate(date)} is not open yet. Choose ${fmtDate(last)} or an earlier date.`}
        />
      )}
    </div>
  );
}
