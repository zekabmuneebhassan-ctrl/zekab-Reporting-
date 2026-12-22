"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { setUserRole, deleteMember, setImportAccess, resetMemberPassword } from "@/lib/actions";
import { Avatar } from "@/components/avatar";

interface Props {
  user: {
    user_id: string;
    email: string;
    role: "admin" | "editor" | "viewer";
    network_scope: string[] | null;
    last_sign_in: string | null;
  };
  networks: { id: string; name: string }[];
  isSelf: boolean;
  importOpen: boolean;
  invitePending: boolean;
  profile?: { name: string; avatarUrl: string | null };
}

function sameScope(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedB = [...b].sort();
  return [...a].sort().every((v, i) => v === sortedB[i]);
}

export function UserRow({ user, networks, isSelf, importOpen, invitePending, profile }: Props) {
  const router = useRouter();
  const [role, setRole] = useState(user.role);
  const [scope, setScope] = useState<string[]>(user.network_scope ?? []);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  // Compares against the props (the last-saved server state), so the button
  // reflects reality across reloads instead of resetting to "unsaved" every render.
  const dirty =
    role !== user.role || !sameScope(scope, user.network_scope ?? []);

  async function remove() {
    if (!confirm(`Remove ${user.email}? They will lose access immediately.`)) {
      return;
    }
    setRemoving(true);
    setRemoveError(null);
    const res = await deleteMember(user.user_id);
    setRemoving(false);
    if (res.ok) {
      router.refresh();
    } else {
      setRemoveError(res.error ?? "Could not remove member.");
    }
  }

  // Admins always have every account.
  const scopeEnabled = role !== "admin";
  const [switching, setSwitching] = useState(false);

  // Takes effect at once; it is separate from the role's Save button.
  async function toggleImport() {
    setSwitching(true);
    setRemoveError(null);
    const res = await setImportAccess(user.user_id, !importOpen);
    if (res.ok) router.refresh();
    else setRemoveError(res.error ?? "Could not change file import.");
    setSwitching(false);
  }

  const [resetting, setResetting] = useState(false);
  const [newPassword, setNewPassword] = useState<string | null>(null);

  async function resetPassword() {
    if (!confirm(`Give ${user.email} a new password? Their old one will stop working.`)) {
      return;
    }
    setResetting(true);
    setRemoveError(null);
    setNewPassword(null);
    const res = await resetMemberPassword(user.user_id);
    setResetting(false);
    if (res.ok && res.tempPassword) setNewPassword(res.tempPassword);
    else setRemoveError(res.error ?? "Could not reset the password.");
  }

  async function save() {
    setBusy(true);
    const fd = new FormData();
    fd.set("user_id", user.user_id);
    fd.set("role", role);
    if (scopeEnabled) scope.forEach((s) => fd.append("network_scope", s));
    const res = await setUserRole(fd);
    setBusy(false);
    if (res.ok) {
      router.refresh();
    }
  }

  return (
    <tr className="border-b border-gray-50 align-top">
      <td className="td font-medium">
        <div className="flex items-center gap-2">
          <Avatar
            url={profile?.avatarUrl ?? null}
            label={profile?.name || user.email}
            className="h-8 w-8 rounded-full bg-gray-100 text-xs text-gray-600"
          />
          <div>
            {profile?.name && <div>{profile.name}</div>}
            <div className={profile?.name ? "text-xs font-normal text-gray-500" : ""}>
              {user.email}
            </div>
            {!isSelf && (
              <button
                type="button"
                className="text-xs font-normal text-brand-600 hover:underline disabled:opacity-50"
                onClick={resetPassword}
                disabled={resetting}
              >
                {resetting ? "Resetting…" : "Reset password"}
              </button>
            )}
          </div>
        </div>
        {newPassword && (
          <div className="mt-2 rounded-lg border border-green-200 bg-green-50 p-2 text-xs font-normal text-green-900">
            <p>New password. Send it to them now; it is shown only once.</p>
            <div className="mt-1 flex items-center gap-2">
              <span className="rounded bg-white px-2 py-1 font-mono ring-1 ring-gray-200">
                {newPassword}
              </span>
              <button
                type="button"
                className="btn-ghost px-2 py-1 text-xs"
                onClick={() =>
                  navigator.clipboard?.writeText(`Email: ${user.email}\nPassword: ${newPassword}`)
                }
              >
                Copy
              </button>
            </div>
          </div>
        )}
      </td>
      <td className="td">
        <select
          className="input w-28"
          value={role}
          onChange={(e) => setRole(e.target.value as Props["user"]["role"])}
        >
          <option value="viewer">viewer</option>
          <option value="editor">editor</option>
          <option value="admin">admin</option>
        </select>
      </td>
      <td className="td">
        {scopeEnabled ? (
          <div className="flex min-w-[17rem] flex-wrap gap-x-3 gap-y-1">
            {networks.map((n) => (
              <label key={n.id} className="flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={scope.includes(n.id)}
                  onChange={(e) =>
                    setScope((s) =>
                      e.target.checked
                        ? [...s, n.id]
                        : s.filter((x) => x !== n.id),
                    )
                  }
                />
                {n.name}
              </label>
            ))}
            <span className="text-xs text-gray-400">
              {scope.length === 0 ? "(all accounts)" : ""}
            </span>
          </div>
        ) : (
          <span className="text-xs text-gray-400">All accounts</span>
        )}
      </td>
      <td className="td">
        {user.role === "editor" ? (
          <button
            type="button"
            role="switch"
            aria-checked={importOpen}
            aria-label={`File import for ${user.email}`}
            onClick={toggleImport}
            disabled={switching}
            className="flex items-center gap-2 text-xs font-medium disabled:opacity-50"
          >
            <span
              className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                importOpen ? "justify-end bg-green-600" : "justify-start bg-gray-300"
              }`}
            >
              <span className="h-4 w-4 rounded-full bg-white shadow" />
            </span>
            {importOpen ? "Open" : "Closed"}
          </button>
        ) : (
          <span className="text-xs text-gray-400">
            {user.role === "admin" ? "Always open" : "Not allowed"}
          </span>
        )}
      </td>
      <td className="td text-xs text-gray-500">
        {invitePending ? (
          <span className="chip bg-amber-100 text-amber-800">Invite not accepted yet</span>
        ) : user.last_sign_in ? (
          new Date(user.last_sign_in).toLocaleString()
        ) : (
          "never"
        )}
      </td>
      <td className="td">
        <div className="flex items-center gap-2">
          <button
            className={dirty ? "btn-primary px-2 py-1 text-xs" : "btn-ghost px-2 py-1 text-xs"}
            onClick={save}
            disabled={busy || !dirty}
          >
            {busy ? "…" : dirty ? "Save" : "✓ Saved"}
          </button>
          {!isSelf && (
            <button
              className="btn-ghost px-2 py-1 text-xs text-neg"
              onClick={remove}
              disabled={removing}
              title="Remove this user"
            >
              {removing ? "…" : "Remove"}
            </button>
          )}
        </div>
        {removeError && (
          <p className="mt-1 text-xs text-neg">{removeError}</p>
        )}
      </td>
    </tr>
  );
}
