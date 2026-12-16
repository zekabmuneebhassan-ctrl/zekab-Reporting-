"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveBrandingSettings } from "@/lib/profile-actions";
import { PictureField, type Picture } from "@/components/picture-field";

export function SettingsForm({
  name,
  subtitle,
  logoUrl,
}: {
  name: string;
  subtitle: string;
  logoUrl: string | null;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(name);
  const [sub, setSub] = useState(subtitle);
  const [picture, setPicture] = useState<Picture>({ file: null, removed: false });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const fd = new FormData();
    fd.set("name", title);
    fd.set("subtitle", sub);
    fd.set("removePicture", String(picture.removed));
    if (picture.file) fd.set("picture", picture.file);
    const res = await saveBrandingSettings(fd);
    setBusy(false);
    setMessage({ ok: res.ok, text: res.ok ? "Saved. Everyone now sees this." : res.error ?? "Could not save." });
    if (res.ok) {
      setPicture({ file: null, removed: false });
      router.refresh();
    }
  }

  return (
    <form onSubmit={save} className="card max-w-xl space-y-4 p-5">
      <div>
        <div className="label">Logo</div>
        <PictureField current={logoUrl} label={title} letters={1} mode="fit" onChange={setPicture} />
      </div>
      <div>
        <label className="label">Dashboard name</label>
        <input className="input" value={title} required maxLength={40} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div>
        <label className="label">Small line under the name</label>
        <input className="input" value={sub} maxLength={60} onChange={(e) => setSub(e.target.value)} />
      </div>
      <button className="btn-primary" disabled={busy}>
        {busy ? "Saving…" : "Save"}
      </button>
      {message && <p className={`text-sm ${message.ok ? "text-pos" : "text-neg"}`}>{message.text}</p>}
    </form>
  );
}
