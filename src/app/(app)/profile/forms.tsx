"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { changePassword, saveProfile } from "@/lib/profile-actions";
import { PictureField, type Picture } from "@/components/picture-field";
import { createClient } from "@/lib/supabase/client";

type Message = { ok: boolean; text: string } | null;

function Note({ message }: { message: Message }) {
  if (!message) return null;
  return <p className={`text-sm ${message.ok ? "text-pos" : "text-neg"}`}>{message.text}</p>;
}

export function ProfileForms({
  name,
  email,
  avatarUrl,
}: {
  name: string;
  email: string;
  avatarUrl: string | null;
}) {
  const router = useRouter();
  const [fullName, setFullName] = useState(name);
  const [picture, setPicture] = useState<Picture>({ file: null, removed: false });
  const [busy, setBusy] = useState(false);
  const [profileMessage, setProfileMessage] = useState<Message>(null);
  const [passwordMessage, setPasswordMessage] = useState<Message>(null);
  const [devicesMessage, setDevicesMessage] = useState<Message>(null);

  async function signOutOthers() {
    if (!window.confirm("Sign out your account on all other devices? This device stays signed in.")) return;
    setBusy(true);
    setDevicesMessage(null);
    const { error } = await createClient().auth.signOut({ scope: "others" });
    setBusy(false);
    setDevicesMessage({
      ok: !error,
      text: error ? error.message : "Done. Your other devices are signed out.",
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProfileMessage(null);
    const fd = new FormData();
    fd.set("name", fullName);
    fd.set("removePicture", String(picture.removed));
    if (picture.file) fd.set("picture", picture.file);
    const res = await saveProfile(fd);
    setBusy(false);
    setProfileMessage({ ok: res.ok, text: res.ok ? "Saved." : res.error ?? "Could not save." });
    if (res.ok) {
      setPicture({ file: null, removed: false });
      router.refresh();
    }
  }

  async function password(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setPasswordMessage(null);
    const res = await changePassword(new FormData(form));
    setBusy(false);
    setPasswordMessage({
      ok: res.ok,
      text: res.ok ? "Password changed." : res.error ?? "Could not change the password.",
    });
    if (res.ok) form.reset();
  }

  return (
    <div className="grid max-w-xl gap-6">
      <form onSubmit={save} className="card space-y-4 p-5">
        <h2 className="text-sm font-semibold text-gray-700">Name and picture</h2>
        <PictureField
          current={avatarUrl}
          label={fullName || email}
          letters={2}
          mode="crop"
          onChange={setPicture}
        />
        <div>
          <label className="label">Your name</label>
          <input
            className="input"
            value={fullName}
            maxLength={60}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="e.g. Muneeb Hassan"
          />
        </div>
        <div>
          <label className="label">Email</label>
          <input className="input text-gray-400" value={email} disabled />
        </div>
        <button className="btn-primary" disabled={busy}>
          Save profile
        </button>
        <Note message={profileMessage} />
      </form>

      <form onSubmit={password} className="card space-y-4 p-5">
        <h2 className="text-sm font-semibold text-gray-700">Change password</h2>
        <div>
          <label className="label">Current password</label>
          <input name="current" type="password" required className="input" autoComplete="current-password" />
        </div>
        <div>
          <label className="label">New password (at least 8 characters)</label>
          <input name="next" type="password" required minLength={8} className="input" autoComplete="new-password" />
        </div>
        <div>
          <label className="label">New password again</label>
          <input name="confirm" type="password" required minLength={8} className="input" autoComplete="new-password" />
        </div>
        <button className="btn-primary" disabled={busy}>
          Change password
        </button>
        <Note message={passwordMessage} />
      </form>

      <div className="card space-y-3 p-5">
        <h2 className="text-sm font-semibold text-gray-700">Other devices</h2>
        <p className="text-sm text-gray-600">
          Lost a phone, or signed in on someone else&apos;s computer? This signs your account out
          everywhere except here.
        </p>
        <button type="button" className="btn-ghost text-neg" onClick={signOutOthers} disabled={busy}>
          Sign out my other devices
        </button>
        <Note message={devicesMessage} />
      </div>
    </div>
  );
}
