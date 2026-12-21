"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

const BAD_LINK = "This link is not valid any more. Links work once and only for a short time.";

/** Where the emailed links (invitation or forgotten password) end up. */
export function SetPasswordForm() {
  const [state, setState] = useState<"checking" | "ready" | "bad">("checking");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const started = useRef(false);

  // Only the link itself opens this form. Being signed in is not enough, since
  // changing a password that way asks for the current one (on My profile).
  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const hash = new URLSearchParams(window.location.hash.slice(1));
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");
    const type = hash.get("type") ?? "";
    if (!access_token || !refresh_token || !["recovery", "invite", "signup"].includes(type)) {
      setState("bad");
      return;
    }
    createClient()
      .auth.setSession({ access_token, refresh_token })
      .then(({ error }) => {
        // Takes the one-time keys out of the address bar and history.
        window.history.replaceState(null, "", window.location.pathname);
        setState(error ? "bad" : "ready");
      });
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== again) {
      setError("The two passwords are not the same.");
      return;
    }
    setSaving(true);
    setError(null);
    const { error } = await createClient().auth.updateUser({ password });
    if (error) {
      setSaving(false);
      setError(error.message);
      return;
    }
    window.location.assign("/dashboard");
  }

  if (state === "checking") {
    return <p className="text-center text-sm text-gray-400">Checking your link…</p>;
  }

  if (state === "bad") {
    return (
      <div className="space-y-4 text-center">
        <p className="text-sm text-neg">{BAD_LINK}</p>
        <Link href="/forgot-password" className="btn-primary inline-block w-full">
          Email me a new link
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label className="label" htmlFor="new">New password (at least 8 characters)</label>
        <input
          id="new"
          type="password"
          required
          minLength={8}
          className="input"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
        />
      </div>
      <div>
        <label className="label" htmlFor="again">New password again</label>
        <input
          id="again"
          type="password"
          required
          minLength={8}
          className="input"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
          autoComplete="new-password"
        />
      </div>
      {error && <p className="text-sm text-neg">{error}</p>}
      <button type="submit" className="btn-primary w-full" disabled={saving}>
        {saving ? "Saving…" : "Save password and sign in"}
      </button>
    </form>
  );
}
