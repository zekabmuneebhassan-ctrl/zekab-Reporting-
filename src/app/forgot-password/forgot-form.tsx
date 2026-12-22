"use client";

import { useState } from "react";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { hasAccount } from "./actions";

const NOT_SENT = "The email could not be sent. Please ask your admin for help.";

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    if (!(await hasAccount(email).catch(() => true))) {
      setLoading(false);
      setError(NOT_SENT);
      return;
    }
    // A separate client whose email link also works when opened on another
    // device, such as a phone. It keeps no sign-in of its own.
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: {
          flowType: "implicit",
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      },
    );
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/set-password`,
    });
    setLoading(false);
    if (error) {
      setError(
        error.status === 429
          ? "Too many emails were asked for. Please try again later."
          : NOT_SENT,
      );
      return;
    }
    setSent(true);
  }

  const back = (
    <p className="text-center text-xs">
      <Link href="/login" className="text-brand-600 hover:underline">
        Back to sign in
      </Link>
    </p>
  );

  if (sent) {
    return (
      <div className="space-y-4">
        <p className="rounded-lg bg-green-50 px-3 py-3 text-sm text-green-900">
          An email with a link is on its way to{" "}
          <strong className="break-all">{email.trim()}</strong>. Check your spam folder too.
        </p>
        {back}
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label className="label" htmlFor="email">Your email</label>
        <input
          id="email"
          type="email"
          required
          className="input"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
        />
      </div>
      {error && <p className="text-sm text-neg">{error}</p>}
      <button type="submit" className="btn-primary w-full" disabled={loading}>
        {loading ? "Sending…" : "Email me a link"}
      </button>
      {back}
    </form>
  );
}
