// Server only: dashboard name/logo and profile pictures, kept in Supabase
// Storage so no database changes are needed.
import { cache } from "react";
import { unstable_noStore as noStore } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";

const BUCKET = "branding";
const SETTINGS = "settings.json";
const MAX_IMAGE_BYTES = 500 * 1024;

export interface Branding {
  name: string;
  subtitle: string;
  logoUrl: string | null;
}

const DEFAULTS: Branding = {
  name: "Gaming Apps",
  subtitle: "Revenue dashboard",
  logoUrl: null,
};

function publicBase(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/(rest\/v1\/?)?$/, "");
  return `${url}/storage/v1/object/public/${BUCKET}/`;
}

/**
 * Accepts only pictures from our own storage. Users can edit their own profile
 * data through Supabase directly, so a stored link cannot be trusted.
 */
export function ownImage(url: unknown): string | null {
  return typeof url === "string" && url.startsWith(publicBase()) ? url : null;
}

export const getBranding = cache(async (): Promise<Branding> => {
  noStore(); // outside the try: Next uses it to mark the page as dynamic
  try {
    const res = await fetch(`${publicBase()}${SETTINGS}?t=${Date.now()}`, {
      cache: "no-store",
    });
    if (!res.ok) return DEFAULTS; // nothing saved yet
    const saved = await res.json();
    return {
      name: typeof saved.name === "string" && saved.name ? saved.name : DEFAULTS.name,
      subtitle: typeof saved.subtitle === "string" ? saved.subtitle : DEFAULTS.subtitle,
      logoUrl: ownImage(saved.logoUrl),
    };
  } catch {
    return DEFAULTS;
  }
});

/** Creates the storage folder the first time something is saved. */
async function storage() {
  const admin = createServiceClient();
  const { error } = await admin.storage.createBucket(BUCKET, {
    public: true,
    fileSizeLimit: MAX_IMAGE_BYTES,
    allowedMimeTypes: ["image/png", "image/jpeg", "application/json"],
  });
  if (error && !/already exists/i.test(error.message)) throw error;
  return admin.storage.from(BUCKET);
}

export async function writeBranding(branding: Branding): Promise<string | null> {
  const bucket = await storage();
  const { error } = await bucket.upload(SETTINGS, Buffer.from(JSON.stringify(branding)), {
    contentType: "application/json",
    cacheControl: "0",
    upsert: true,
  });
  return error?.message ?? null;
}

export async function uploadImage(
  name: string,
  file: File,
): Promise<{ url?: string; error?: string }> {
  if (file.size > MAX_IMAGE_BYTES) return { error: "That picture is too large." };
  const bytes = Buffer.from(await file.arrayBuffer());
  // Check the file's own signature rather than trusting its declared type.
  const png = bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!png && !jpeg) return { error: "Please choose a PNG or JPG picture." };

  // A new file name each time, so browsers never show the old picture.
  const path = `${name}-${Date.now()}.${png ? "png" : "jpg"}`;
  const bucket = await storage();
  const { error } = await bucket.upload(path, bytes, {
    contentType: png ? "image/png" : "image/jpeg",
    cacheControl: "31536000",
  });
  return error ? { error: error.message } : { url: publicBase() + path };
}

export async function removeImage(url: string | null): Promise<void> {
  if (!ownImage(url)) return;
  const bucket = await storage();
  await bucket.remove([url!.slice(publicBase().length)]);
}
