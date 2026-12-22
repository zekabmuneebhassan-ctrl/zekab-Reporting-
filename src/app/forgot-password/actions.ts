"use server";

import { createServiceClient } from "@/lib/supabase/server";

/** Whether this email belongs to someone who can sign in. */
export async function hasAccount(email: string): Promise<boolean> {
  const wanted = email.trim().toLowerCase();
  const { data, error } = await createServiceClient().auth.admin.listUsers({ perPage: 1000 });
  // If the list cannot be read, try to send rather than turn a real person away.
  if (error) return true;
  return data.users.some((u) => u.email?.toLowerCase() === wanted);
}
