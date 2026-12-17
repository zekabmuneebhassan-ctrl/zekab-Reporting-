"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@supabase/ssr";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireRole, requireUser } from "@/lib/auth";
import { getBranding, removeImage, uploadImage, writeBranding } from "@/lib/branding";

type Result = { ok: boolean; error?: string };

const text = (form: FormData, key: string, max: number) =>
  String(form.get(key) ?? "").trim().slice(0, max);

function picked(form: FormData, key: string): File | null {
  const f = form.get(key);
  return f && typeof f !== "string" && f.size > 0 ? f : null;
}

/** Admin: the dashboard's name, subtitle and logo, shown to everyone. */
export async function saveBrandingSettings(form: FormData): Promise<Result> {
  await requireRole(["admin"]);
  const name = text(form, "name", 40);
  if (!name) return { ok: false, error: "The dashboard needs a name." };

  const current = await getBranding();
  let logoUrl = form.get("removePicture") === "true" ? null : current.logoUrl;
  const file = picked(form, "picture");
  if (file) {
    const res = await uploadImage("logo", file);
    if (!res.url) return { ok: false, error: res.error };
    logoUrl = res.url;
  }

  const error = await writeBranding({ name, subtitle: text(form, "subtitle", 60), logoUrl });
  if (error) return { ok: false, error };
  if (logoUrl !== current.logoUrl) await removeImage(current.logoUrl);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Any signed-in person: their own name and picture. */
export async function saveProfile(form: FormData): Promise<Result> {
  const me = await requireUser();

  let avatarUrl = form.get("removePicture") === "true" ? null : me.avatarUrl;
  const file = picked(form, "picture");
  if (file) {
    const res = await uploadImage(`avatar-${me.id}`, file);
    if (!res.url) return { ok: false, error: res.error };
    avatarUrl = res.url;
  }

  // Always the signed-in person's own id, never one sent by the browser.
  const { error } = await createServiceClient().auth.admin.updateUserById(me.id, {
    user_metadata: { full_name: text(form, "name", 60), avatar_url: avatarUrl },
  });
  if (error) return { ok: false, error: error.message };
  if (avatarUrl !== me.avatarUrl) await removeImage(me.avatarUrl);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Any signed-in person: change their own password. */
export async function changePassword(form: FormData): Promise<Result> {
  const me = await requireUser();
  const current = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  if (next.length < 8) {
    return { ok: false, error: "The new password needs at least 8 characters." };
  }
  if (next !== String(form.get("confirm") ?? "")) {
    return { ok: false, error: "The two new passwords are not the same." };
  }
  if (!me.email) return { ok: false, error: "This account has no email." };

  // Confirm the current password with a separate client that keeps no cookies,
  // so the person's own session is left alone.
  const check = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => [], setAll: () => {} } },
  );
  const { error: wrong } = await check.auth.signInWithPassword({
    email: me.email,
    password: current,
  });
  if (wrong) return { ok: false, error: "The current password is not correct." };

  const { error } = await (await createClient()).auth.updateUser({ password: next });
  return error ? { ok: false, error: error.message } : { ok: true };
}
