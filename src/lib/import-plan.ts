// Compares an uploaded file with what the dashboard already holds, and works out
// what to save and what to delete. Pure logic: it never touches the database.
import { appKey, type ImportRow, type SheetImport } from "./import-parse";

/**
 * update  = add new entries and overwrite changed ones; keep everything else.
 * replace = afterwards the dashboard holds exactly what is in the file.
 */
export type ImportMode = "update" | "replace";

export interface Snapshot {
  accounts: { id: string; name: string; active: boolean }[];
  apps: { id: string; network_id: string; name: string; active: boolean }[];
  /** [id, app_id, date, admob, inapp, campaign, installs, uninstalls, active users] */
  rows: [
    string, string, string, number, number, number,
    number | null, number | null, number | null,
  ][];
}

export interface AccountPlan {
  account: string;
  isNew: boolean;
  newApps: string[];
  added: number;
  changed: number;
  same: number;
  skippedDeleted: number;
  skippedNotAllowed: number;
  toSave: ImportRow[];
}

export interface ImportPlan {
  accounts: AccountPlan[];
  /** Only filled in replace mode. */
  remove: {
    rowIds: string[];
    appIds: string[];
    accountIds: string[];
    totalRows: number;
    totalApps: number;
  };
  /** Previously deleted accounts and apps that the file brings back. */
  restore: { accountIds: string[]; appIds: string[] };
}

const cents = (n: number) => Math.round(n * 100);

/** Exact name first, then ignoring capitals and spacing. */
function findByName<T extends { name: string }>(list: T[], name: string): T | undefined {
  return list.find((x) => x.name === name) ?? list.find((x) => appKey(x.name) === appKey(name));
}

export function planImport(
  file: SheetImport[],
  snap: Snapshot,
  mode: ImportMode,
  isAdmin: boolean,
): ImportPlan {
  const existing = new Map(snap.rows.map((r) => [`${r[1]}|${r[2]}`, r]));
  const appsByAccount = new Map<string, Snapshot["apps"]>();
  for (const a of snap.apps) {
    const list = appsByAccount.get(a.network_id);
    if (list) list.push(a);
    else appsByAccount.set(a.network_id, [a]);
  }

  const keptRows = new Set<string>();
  const keptApps = new Set<string>();
  const keptAccounts = new Set<string>();
  const restore = { accountIds: [] as string[], appIds: [] as string[] };

  const accounts = file.map((sheet): AccountPlan => {
    const account = findByName(snap.accounts, sheet.account);
    const plan: AccountPlan = {
      account: account?.name ?? sheet.account,
      isNew: !account,
      newApps: [],
      added: 0,
      changed: 0,
      same: 0,
      skippedDeleted: 0,
      skippedNotAllowed: 0,
      toSave: [],
    };
    if (account) {
      keptAccounts.add(account.id);
      if (mode === "replace" && !account.active) restore.accountIds.push(account.id);
    }
    const apps = (account && appsByAccount.get(account.id)) || [];
    const newApps = new Map<string, string>();

    for (const row of sheet.rows) {
      const app = findByName(apps, row.app);
      if (app) {
        keptApps.add(app.id);
        if (mode === "replace" && !app.active && !restore.appIds.includes(app.id)) {
          restore.appIds.push(app.id);
        }
      }
      if (mode === "update" && ((account && !account.active) || (app && !app.active))) {
        plan.skippedDeleted++;
        continue;
      }
      if (!app) {
        if (!isAdmin) {
          plan.skippedNotAllowed++;
          continue;
        }
        if (!newApps.has(appKey(row.app))) newApps.set(appKey(row.app), row.app);
      }

      const old = app && existing.get(`${app.id}|${row.date}`);
      if (old) keptRows.add(old[0]);
      // A value the file doesn't have: keep the old one when updating.
      const keep = mode === "update" ? old : undefined;
      const next: ImportRow = {
        app: app?.name ?? newApps.get(appKey(row.app))!,
        date: row.date,
        admob_revenue: row.admob_revenue ?? keep?.[3] ?? 0,
        inapp_revenue: row.inapp_revenue ?? keep?.[4] ?? 0,
        campaign_spend: row.campaign_spend ?? keep?.[5] ?? 0,
        installs: row.installs ?? keep?.[6] ?? undefined,
        uninstalls: row.uninstalls ?? keep?.[7] ?? undefined,
        active_users: row.active_users ?? keep?.[8] ?? undefined,
      };

      if (!old) {
        plan.added++;
      } else if (
        cents(next.admob_revenue!) !== cents(old[3]) ||
        cents(next.inapp_revenue!) !== cents(old[4]) ||
        cents(next.campaign_spend!) !== cents(old[5]) ||
        (next.installs ?? null) !== old[6] ||
        (next.uninstalls ?? null) !== old[7] ||
        (next.active_users ?? null) !== old[8]
      ) {
        plan.changed++;
      } else {
        plan.same++;
        continue;
      }
      plan.toSave.push(next);
    }
    plan.newApps = Array.from(newApps.values());
    return plan;
  });

  const remove = {
    rowIds: [] as string[],
    appIds: [] as string[],
    accountIds: [] as string[],
    totalRows: 0,
    totalApps: 0,
  };
  if (mode === "replace") {
    remove.accountIds = snap.accounts.filter((a) => !keptAccounts.has(a.id)).map((a) => a.id);
    const gone = snap.apps.filter((a) => !keptApps.has(a.id));
    remove.totalApps = gone.length;
    // Apps and rows under a removed account or app go with it (cascade).
    remove.appIds = gone.filter((a) => keptAccounts.has(a.network_id)).map((a) => a.id);
    for (const r of snap.rows) {
      if (keptRows.has(r[0])) continue;
      remove.totalRows++;
      if (keptApps.has(r[1])) remove.rowIds.push(r[0]);
    }
  }

  return { accounts, remove, restore };
}
