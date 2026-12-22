"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireImport, requireRole, requireUser } from "@/lib/auth";
import { getApps, getMetricsRange, getNetworks } from "@/lib/queries";
import { lastEntryDate, fmtTime, parseTime } from "@/lib/format";
import { getAppOrder, writeAppOrder, type AppOrder } from "@/lib/branding";
import { toCsv } from "@/lib/csv";
import { buildWorkbook } from "@/lib/workbook";
import { appKey, mergeRows } from "@/lib/import-parse";
import type { Snapshot } from "@/lib/import-plan";

export interface ActionResult {
  ok: boolean;
  error?: string;
}

/** Upsert one daily_metrics row. Editors+admins only (RLS also enforces scope). */
export async function saveDailyMetric(
  form: FormData,
): Promise<ActionResult> {
  const user = await requireRole(["admin", "editor"]);
  const supabase = await createClient();

  const engagement = parseTime(String(form.get("engagement") ?? ""));
  if (engagement === undefined) {
    return { ok: false, error: "Engagement time must look like 2:07 (minutes:seconds)." };
  }
  const installs = numOrNull(form.get("installs"));
  const uninstalls = numOrNull(form.get("uninstalls"));
  if ([installs, uninstalls].some((n) => n !== null && !Number.isInteger(n))) {
    return { ok: false, error: "Installs and uninstalls must be whole numbers." };
  }

  const payload = {
    app_id: String(form.get("app_id")),
    date: String(form.get("date")),
    active_users: engagement,
    installs,
    uninstalls,
    admob_revenue: num(form.get("admob_revenue")),
    inapp_revenue: num(form.get("inapp_revenue")),
    campaign_spend: num(form.get("campaign_spend")),
    source: "manual" as const,
    entered_by: user.id,
  };

  if (!payload.app_id || !payload.date) {
    return { ok: false, error: "App and date are required." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.date) || payload.date > lastEntryDate()) {
    return { ok: false, error: "Only dates before today can be added or edited." };
  }

  const { error } = await supabase
    .from("daily_metrics")
    .upsert(payload, { onConflict: "app_id,date" });

  if (error) return { ok: false, error: error.message };
  revalidatePath("/dashboard");
  revalidatePath("/monthly");
  return { ok: true };
}

/** Save the order of apps on Data entry, for the accounts that were changed. */
export async function saveAppOrder(changes: AppOrder): Promise<ActionResult> {
  const user = await requireRole(["admin", "editor"]);
  const scope = user.role === "editor" ? user.networkScope ?? [] : [];
  const apps = await getApps();

  try {
    const order = await getAppOrder();
    for (const [accountId, appIds] of Object.entries(changes)) {
      if (scope.length > 0 && !scope.includes(accountId)) {
        return { ok: false, error: "You cannot arrange that account." };
      }
      const own = new Set(apps.filter((a) => a.network_id === accountId).map((a) => a.id));
      const ids = [...new Set(appIds)].filter((id) => own.has(id));
      // Apps not shown on this date keep a place after the ones that were moved.
      const hidden = (order[accountId] ?? []).filter((id) => own.has(id) && !ids.includes(id));
      order[accountId] = [...ids, ...hidden];
    }
    const error = await writeAppOrder(order);
    if (error) return { ok: false, error };
  } catch {
    return { ok: false, error: "Could not save the order. Please try again." };
  }
  revalidatePath("/entry");
  return { ok: true };
}

/** Upsert one 12-hour report row. */
export async function saveTwelveHour(form: FormData): Promise<ActionResult> {
  const user = await requireRole(["admin", "editor"]);
  const supabase = await createClient();

  const slot = String(form.get("slot") || "first") === "second" ? "second" : "first";
  const payload = {
    app_id: String(form.get("app_id")),
    report_date: String(form.get("report_date")),
    slot,
    // First half ends at noon, second half ends at midnight.
    cutoff_time: slot === "first" ? "12:00" : "00:00",
    admob_revenue: num(form.get("admob_revenue")),
    google_ads_spend: num(form.get("google_ads_spend")),
    entered_by: user.id,
  };
  if (!payload.app_id || !payload.report_date) {
    return { ok: false, error: "App and date are required." };
  }

  const { error } = await supabase
    .from("twelve_hour_reports")
    .upsert(payload, { onConflict: "app_id,report_date,slot" });

  if (error) return { ok: false, error: error.message };
  revalidatePath("/twelve-hour");
  return { ok: true };
}

/** Editor+admin: save 12-hour figures for MANY apps at once (one slot/date). */
export async function saveTwelveHourBulk(
  rows: { app_id: string; admob_revenue: number; google_ads_spend: number }[],
  meta: { report_date: string; slot: "first" | "second" },
): Promise<ActionResult & { saved?: number }> {
  const user = await requireRole(["admin", "editor"]);
  const supabase = await createClient();
  const slot = meta.slot === "second" ? "second" : "first";

  const payload = rows
    .filter((r) => r.app_id)
    .map((r) => ({
      app_id: r.app_id,
      report_date: meta.report_date,
      slot,
      cutoff_time: slot === "first" ? "12:00" : "00:00",
      admob_revenue: Number(r.admob_revenue) || 0,
      google_ads_spend: Number(r.google_ads_spend) || 0,
      entered_by: user.id,
    }));

  if (payload.length === 0) {
    return { ok: false, error: "Add at least one app." };
  }
  const { error } = await supabase
    .from("twelve_hour_reports")
    .upsert(payload, { onConflict: "app_id,report_date,slot" });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/twelve-hour");
  return { ok: true, saved: payload.length };
}

/** Admin: create/rename a network. */
export async function saveNetwork(form: FormData): Promise<ActionResult> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const id = form.get("id") ? String(form.get("id")) : null;
  const row = {
    name: String(form.get("name")).trim(),
    platform: String(form.get("platform") || "Android"),
    active: form.get("active") === "on" || form.get("active") === "true",
  };
  if (!row.name) return { ok: false, error: "Name is required." };

  const q = id
    ? supabase.from("networks").update(row).eq("id", id)
    : supabase.from("networks").insert(row);
  const { error } = await q;
  if (error) return { ok: false, error: addError(error) };
  revalidatePath("/admin/networks");
  return { ok: true };
}

function addError(error: { code?: string; message: string }): string {
  return error.code === "23505"
    ? "That name already exists. If you deleted it, use Restore instead."
    : error.message;
}

/** Admin: create/rename an app under a network. */
export async function saveApp(form: FormData): Promise<ActionResult> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const id = form.get("id") ? String(form.get("id")) : null;
  const row = {
    network_id: String(form.get("network_id")),
    name: String(form.get("name")).trim(),
    package_name: String(form.get("package_name") || "") || null,
    active: form.get("active") === "on" || form.get("active") === "true",
  };
  if (!row.network_id || !row.name) {
    return { ok: false, error: "Account and app name are required." };
  }
  const q = id
    ? supabase.from("apps").update(row).eq("id", id)
    : supabase.from("apps").insert(row);
  const { error } = await q;
  if (error) return { ok: false, error: addError(error) };
  revalidatePath("/admin/networks");
  return { ok: true };
}

/**
 * Admin: "delete" or restore an account or app. This only switches its `active`
 * flag, so every daily_metrics and 12-hour record stays in the reports.
 */
export async function setDeleted(
  kind: "account" | "app",
  id: string,
  deleted: boolean,
): Promise<ActionResult> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from(kind === "account" ? "networks" : "apps")
    .update({ active: !deleted })
    .eq("id", id)
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!data?.length) return { ok: false, error: "Nothing was changed." };
  revalidatePath("/admin/networks");
  revalidatePath("/entry");
  revalidatePath("/twelve-hour");
  return { ok: true };
}

/** Admin: set a user's role and, for editors and viewers, which accounts they get. */
export async function setUserRole(form: FormData): Promise<ActionResult> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const user_id = String(form.get("user_id"));
  const role = String(form.get("role")) as "admin" | "editor" | "viewer";
  const scopeRaw = form.getAll("network_scope").map(String).filter(Boolean);
  const network_scope = role !== "admin" && scopeRaw.length ? scopeRaw : null;

  if (!user_id) return { ok: false, error: "Missing user." };
  const { error } = await supabase
    .from("user_roles")
    .upsert({ user_id, role, network_scope }, { onConflict: "user_id" });
  if (error) return { ok: false, error: error.message };
  // Someone who stops being an editor starts closed if made one again.
  if (role !== "editor") {
    const res = await setImportAccess(user_id, false);
    if (!res.ok) return res;
  }
  revalidatePath("/admin/users");
  return { ok: true };
}

/** Admin: open or close file import for one editor. */
export async function setImportAccess(
  user_id: string,
  open: boolean,
): Promise<ActionResult> {
  await requireRole(["admin"]);
  if (!user_id) return { ok: false, error: "Missing user." };
  const admin = createServiceClient();
  const { error } = await admin.auth.admin.updateUserById(user_id, {
    app_metadata: { can_import: open },
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/admin/users");
  return { ok: true };
}

/**
 * Admin-only: create a new member (auth user) with an editor/viewer role.
 * Uses the service-role client (required to create auth users). Either an
 * invitation is emailed, so the person proves the address is theirs and chooses
 * a password, or a temporary password is returned for the admin to share. Admins are intentionally NOT creatable here — promote an
 * existing user via setUserRole if you need another admin.
 */
export async function createMember(
  form: FormData,
): Promise<ActionResult & { tempPassword?: string; email?: string; invited?: boolean }> {
  await requireRole(["admin"]);

  const email = String(form.get("email") || "").trim().toLowerCase();
  const role = String(form.get("role") || "viewer");
  const provided = String(form.get("password") || "");

  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return { ok: false, error: "Enter a valid email address." };
  }
  if (role !== "editor" && role !== "viewer") {
    return { ok: false, error: "Role must be editor or viewer." };
  }
  const invite = form.get("method") === "invite";
  const password =
    provided.length >= 8 ? provided : generatePassword();

  const admin = createServiceClient();

  // 1) Create the auth user: by invitation, or ready to sign in straight away.
  const origin = (await headers()).get("origin") ?? "";
  const { data, error } = invite
    ? await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo: `${origin}/set-password`,
      })
    : await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) {
    const message = error?.message ?? "Could not create the user.";
    if (invite && /rate limit/i.test(message)) {
      return { ok: false, error: "Too many emails for now. Try again later." };
    }
    if (invite && /not authorized|sending|smtp/i.test(message)) {
      return {
        ok: false,
        error:
          "The email could not be sent. Set up email sending in Supabase, or choose a temporary password instead.",
      };
    }
    return { ok: false, error: message };
  }

  // 2) Set their role. A trigger already inserted a 'viewer' row; upsert the
  //    chosen role over it.
  const { error: roleErr } = await admin
    .from("user_roles")
    .upsert(
      { user_id: data.user.id, role, network_scope: null },
      { onConflict: "user_id" },
    );
  if (roleErr) return { ok: false, error: roleErr.message };

  revalidatePath("/admin/users");
  return invite ? { ok: true, invited: true, email } : { ok: true, tempPassword: password, email };
}

const EXPORT_COLUMNS = [
  { key: "date", label: "Date" },
  { key: "network_name", label: "Account" },
  { key: "app_name", label: "App" },
  { key: "engagement", label: "Engagement time" },
  { key: "installs", label: "Installs" },
  { key: "uninstalls", label: "Uninstalls" },
  { key: "admob_revenue", label: "AdMob revenue" },
  { key: "inapp_revenue", label: "In-app revenue" },
  { key: "campaign_spend", label: "Campaign spend" },
  { key: "net", label: "Net" },
  { key: "source", label: "Source" },
] as const;

/**
 * Any signed-in role: export daily_metrics for an inclusive custom date range
 * as a CSV string, optionally narrowed to one network. Read-only, so it uses
 * the caller's own session (RLS already allows all authenticated roles to
 * read daily_metrics).
 */
export async function exportMetricsCsv(
  from: string,
  to: string,
  networkId?: string,
): Promise<ActionResult & { csv?: string; filename?: string; rows?: number }> {
  await requireUser();

  const invalid = checkDateRange(from, to);
  if (invalid) return { ok: false, error: invalid };

  let rows = await getMetricsRange(from, to);
  if (networkId) rows = rows.filter((r) => r.network_id === networkId);

  const csv = toCsv(
    EXPORT_COLUMNS,
    rows.map((r) => ({ ...r, engagement: fmtTime(r.active_users) })),
  );
  const filename = `metrics_${from}_to_${to}.csv`;
  return { ok: true, csv, filename, rows: rows.length };
}

/** Same data as the CSV, as an Excel workbook (base64 encoded). */
export async function exportWorkbook(
  from: string,
  to: string,
  networkId?: string,
): Promise<ActionResult & { file?: string; filename?: string; rows?: number }> {
  await requireUser();

  const invalid = checkDateRange(from, to);
  if (invalid) return { ok: false, error: invalid };

  let rows = await getMetricsRange(from, to);
  if (networkId) rows = rows.filter((r) => r.network_id === networkId);
  if (rows.length === 0) return { ok: true, rows: 0 };

  const file = (await buildWorkbook(rows, from, to)).toString("base64");
  const filename = `Summary_${from}_to_${to}.xlsx`;
  return { ok: true, file, filename, rows: rows.length };
}

function checkDateRange(from: string, to: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return "Enter valid start and end dates.";
  }
  if (from > to) return "Start date must be on or before the end date.";
  return null;
}

/**
 * Admin-only: permanently remove a member (auth user). Deleting the auth user
 * cascades to their user_roles row (see 0001_init.sql). Admins can't remove
 * their own account, to avoid locking everyone out.
 */
export async function deleteMember(user_id: string): Promise<ActionResult> {
  const me = await requireRole(["admin"]);
  if (!user_id) return { ok: false, error: "Missing user." };
  if (user_id === me.id) {
    return { ok: false, error: "You can't remove your own account." };
  }

  const admin = createServiceClient();
  const { error } = await admin.auth.admin.deleteUser(user_id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/admin/users");
  return { ok: true };
}

function generatePassword(): string {
  const chars =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#%";
  let out = "";
  for (let i = 0; i < 14; i++)
    out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

/**
 * Bulk import for a raw worksheet-style CSV (date, app under an account-name
 * header, loosely-named metric columns). Matches apps by name under the given
 * account; admins may also auto-create the account and/or any apps that don't
 * exist yet (editors get a clear error naming what's missing instead).
 */
export async function bulkImportSmart(
  accountName: string,
  rows: {
    app: string;
    date: string;
    admob_revenue?: number;
    inapp_revenue?: number;
    campaign_spend?: number;
    installs?: number;
    uninstalls?: number;
    active_users?: number;
  }[],
): Promise<
  ActionResult & {
    inserted?: number;
    createdApps?: number;
    createdAccount?: boolean;
    skippedDeleted?: number;
  }
> {
  const user = await requireImport();
  const name = accountName.trim();
  if (!name) return { ok: false, error: "Missing account name." };
  if (rows.length === 0) return { ok: false, error: "No rows to import." };

  const supabase = await createClient();
  const isAdmin = user.role === "admin";

  let { data: net } = await supabase
    .from("networks")
    .select("id, active")
    .eq("name", name)
    .maybeSingle();
  if (net && !net.active) {
    return { ok: true, inserted: 0, skippedDeleted: rows.length };
  }
  let createdAccount = false;
  if (!net) {
    if (!isAdmin) {
      return {
        ok: false,
        error: `Account "${name}" doesn't exist, or you don't have access to it. Ask an admin.`,
      };
    }
    const { data: inserted, error } = await supabase
      .from("networks")
      .insert({ name, platform: /\bios\b/i.test(name) ? "iOS" : "Android" })
      .select("id, active")
      .single();
    if (error) return { ok: false, error: error.message };
    net = inserted;
    createdAccount = true;
  }
  const networkId = net!.id;

  const uniqueAppNames = Array.from(
    new Map(
      rows.map((r) => [appKey(r.app), r.app.trim()] as const).filter(([k]) => k),
    ).values(),
  );
  const { data: existingApps } = await supabase
    .from("apps")
    .select("id, name, active")
    .eq("network_id", networkId);
  const deletedKeys = new Set(
    (existingApps ?? []).filter((a) => !a.active).map((a) => appKey(a.name)),
  );
  const appIdByName = new Map(
    (existingApps ?? []).map((a) => [appKey(a.name), a.id as string]),
  );
  const missing = uniqueAppNames.filter((n) => !appIdByName.has(appKey(n)));

  let createdApps = 0;
  if (missing.length > 0) {
    if (!isAdmin) {
      return {
        ok: false,
        error: `${missing.length} app(s) under "${name}" don't exist yet — ask an admin to add them first: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}`,
      };
    }
    const { data: insertedApps, error } = await supabase
      .from("apps")
      .insert(missing.map((n) => ({ network_id: networkId, name: n })))
      .select("id, name");
    if (error) return { ok: false, error: error.message };
    for (const a of insertedApps ?? []) {
      appIdByName.set(appKey(a.name), a.id);
    }
    createdApps = insertedApps?.length ?? 0;
  }

  const merged = mergeRows(rows);
  const skippedDeleted = merged.filter((r) => deletedKeys.has(appKey(r.app))).length;
  const payload = merged
    .filter((r) => !deletedKeys.has(appKey(r.app)))
    .filter((r) => r.date && appIdByName.has(appKey(r.app)))
    .map((r) => ({
      app_id: appIdByName.get(appKey(r.app))!,
      date: r.date,
      admob_revenue: r.admob_revenue ?? 0,
      inapp_revenue: r.inapp_revenue ?? 0,
      campaign_spend: r.campaign_spend ?? 0,
      installs: r.installs,
      uninstalls: r.uninstalls,
      active_users: r.active_users,
      source: "manual" as const,
      entered_by: user.id,
    }));
  if (payload.length === 0 && skippedDeleted > 0) {
    return { ok: true, inserted: 0, createdApps, createdAccount, skippedDeleted };
  }
  if (payload.length === 0) {
    return { ok: false, error: "No valid rows (each needs an app name and a date)." };
  }

  const { error } = await supabase
    .from("daily_metrics")
    .upsert(payload, { onConflict: "app_id,date" });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/dashboard");
  revalidatePath("/monthly");
  revalidatePath("/admin/networks");
  return { ok: true, inserted: payload.length, createdApps, createdAccount, skippedDeleted };
}

/** Everything an uploaded file is compared against before importing. */
export async function getImportSnapshot(): Promise<
  ActionResult & { snapshot?: Snapshot }
> {
  await requireImport();
  const [accounts, apps, metrics] = await Promise.all([
    getNetworks(),
    getApps(),
    getMetricsRange("1900-01-01", "2999-12-31"),
  ]);
  return {
    ok: true,
    snapshot: {
      accounts: accounts.map((a) => ({ id: a.id, name: a.name, active: a.active })),
      apps: apps.map((a) => ({
        id: a.id,
        network_id: a.network_id,
        name: a.name,
        active: a.active,
      })),
      rows: metrics.map((m) => [
        m.id, m.app_id, m.date, m.admob_revenue, m.inapp_revenue,
        m.campaign_spend, m.installs, m.uninstalls, m.active_users,
      ]),
    },
  };
}

/** Admin: bring back deleted accounts/apps that a "replace" file contains. */
export async function restoreForImport(
  accountIds: string[],
  appIds: string[],
): Promise<ActionResult> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  for (const [table, ids] of [
    ["networks", accountIds],
    ["apps", appIds],
  ] as const) {
    if (!ids.length) continue;
    const { error } = await supabase.from(table).update({ active: true }).in("id", ids);
    if (error) return { ok: false, error: error.message };
  }
  return { ok: true };
}

/**
 * Admin: the "delete old" half of a replace import, run only after the new data
 * has been saved. Permanently deletes the listed records and all 12-hour
 * reports. User logins and roles are not touched.
 */
export async function deleteOldData(old: {
  rowIds: string[];
  appIds: string[];
  accountIds: string[];
  twelveHour: boolean;
}): Promise<ActionResult> {
  await requireRole(["admin"]);
  const supabase = await createClient();

  // Ids travel in the request address, so delete in small batches.
  for (const [table, ids] of [
    ["daily_metrics", old.rowIds],
    ["apps", old.appIds],
    ["networks", old.accountIds],
  ] as const) {
    for (let i = 0; i < ids.length; i += 150) {
      const { error } = await supabase.from(table).delete().in("id", ids.slice(i, i + 150));
      if (error) return { ok: false, error: error.message };
    }
  }
  if (old.twelveHour) {
    const { error } = await supabase
      .from("twelve_hour_reports")
      .delete()
      .not("id", "is", null);
    if (error) return { ok: false, error: error.message };
  }

  revalidatePath("/dashboard");
  revalidatePath("/monthly");
  revalidatePath("/entry");
  revalidatePath("/twelve-hour");
  revalidatePath("/admin/networks");
  return { ok: true };
}

function num(v: FormDataEntryValue | null): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function numOrNull(v: FormDataEntryValue | null): number | null {
  if (v === null || String(v).trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export { requireUser };

/**
 * Admin-only: give someone who forgot their password a new temporary one, which
 * the admin passes on. Your own password is changed on My profile instead.
 */
export async function resetMemberPassword(
  user_id: string,
): Promise<ActionResult & { tempPassword?: string }> {
  const me = await requireRole(["admin"]);
  if (!user_id) return { ok: false, error: "Missing user." };
  if (user_id === me.id) {
    return { ok: false, error: "Change your own password under Edit profile." };
  }
  const password = generatePassword();
  const { error } = await createServiceClient().auth.admin.updateUserById(user_id, {
    password,
    // Lets someone who never opened an invitation sign in too.
    email_confirm: true,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/admin/users");
  return { ok: true, tempPassword: password };
}
