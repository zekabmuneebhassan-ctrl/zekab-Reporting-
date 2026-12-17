import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Daily "stay awake" check, run by Vercel Cron (see vercel.json). Supabase can
 * pause a free project that is not used, so this reads one row each day.
 *
 * Open to anyone on purpose: it changes nothing and returns no data.
 */
export async function GET() {
  const checkedAt = new Date().toISOString();
  const { error } = await createServiceClient().from("networks").select("id").limit(1);

  if (error) {
    console.error("keepalive failed:", error.message);
    return NextResponse.json(
      { ok: false, message: "Could not reach the database.", checkedAt },
      { status: 500 },
    );
  }
  return NextResponse.json({ ok: true, message: "Database is awake.", checkedAt });
}
