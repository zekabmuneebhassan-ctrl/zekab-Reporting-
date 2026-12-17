"use client";

import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { leaveSafely } from "@/lib/unsaved";

export function SignOutButton() {
  const router = useRouter();
  const supabase = createClient();
  return (
    <button
      className="w-full rounded-lg px-3 py-2 text-left text-sm text-gray-300 hover:bg-white/10"
      onClick={() =>
        leaveSafely(async () => {
          // Only this device; the same person stays signed in elsewhere.
          await supabase.auth.signOut({ scope: "local" });
          router.push("/login");
          router.refresh();
        }, "sign out")
      }
    >
      Sign out
    </button>
  );
}
