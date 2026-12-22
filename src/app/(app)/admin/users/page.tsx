import { requireRole } from "@/lib/auth";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { getNetworks } from "@/lib/queries";
import { ownImage } from "@/lib/branding";
import { PageHeader, EmptyState } from "@/components/ui";
import { UserRow } from "./user-row";
import { AddMember } from "./add-member";

export const dynamic = "force-dynamic";

interface AdminUser {
  user_id: string;
  email: string;
  role: "admin" | "editor" | "viewer";
  network_scope: string[] | null;
  last_sign_in: string | null;
}

export default async function UsersPage() {
  const me = await requireRole(["admin"]);
  const supabase = await createClient();
  const [{ data }, networks, auth, viewLimit] = await Promise.all([
    supabase.rpc("admin_list_users"),
    getNetworks(),
    createServiceClient().auth.admin.listUsers({ perPage: 1000 }),
    // Exists only once 0005_view_scope.sql has been run in Supabase.
    supabase.rpc("my_scope"),
  ]);
  const canImport = new Set(
    (auth.data?.users ?? [])
      .filter((u) => u.app_metadata?.can_import === true)
      .map((u) => u.id),
  );
  const users = (data as AdminUser[]) ?? [];
  // Invited people who have not opened their link yet.
  const pending = new Set(
    (auth.data?.users ?? []).filter((u) => !u.email_confirmed_at).map((u) => u.id),
  );

  const profiles = new Map(
    (auth.data?.users ?? []).map((u) => [
      u.id,
      {
        name: String(u.user_metadata?.full_name ?? "").trim().slice(0, 60),
        avatarUrl: ownImage(u.user_metadata?.avatar_url),
      },
    ]),
  );

  return (
    <div>
      <PageHeader
        title="Users & roles"
        subtitle="Add members and assign roles. Enforced by Postgres RLS."
      />
      <div className="mb-5">
        <AddMember />
      </div>

      {viewLimit.error && (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Hiding accounts is not switched on yet, so everyone can still see every account. Run
          supabase/migrations/0005_view_scope.sql once in the Supabase SQL Editor.
        </p>
      )}
      <p className="mb-2 text-xs text-gray-500">
        Tick the accounts an editor or viewer may use, then press Save. Nothing ticked means all
        accounts.
      </p>

      {users.length === 0 ? (
        <EmptyState message="No users found." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="min-w-full">
            <thead className="border-b border-gray-100">
              <tr>
                <th className="th">Email</th>
                <th className="th">Role</th>
                <th className="th">Accounts they get</th>
                <th className="th">File import</th>
                <th className="th">Last sign-in</th>
                <th className="th"></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <UserRow
                  key={u.user_id}
                  user={u}
                  importOpen={canImport.has(u.user_id)}
                  invitePending={pending.has(u.user_id)}
                  profile={profiles.get(u.user_id)}
                  networks={networks.map((n) => ({ id: n.id, name: n.name }))}
                  isSelf={u.user_id === me.id}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
