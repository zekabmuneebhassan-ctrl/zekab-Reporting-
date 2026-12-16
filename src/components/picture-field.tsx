"use client";

import { useState } from "react";
import { Avatar } from "./avatar";

const SIZE = 256;

/**
 * Shrinks a chosen picture to a small square before upload. "crop" fills the
 * square (photos); "fit" keeps the whole image (logos).
 */
async function shrink(file: File, mode: "crop" | "fit"): Promise<File> {
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d")!;
  if (mode === "crop") {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, SIZE, SIZE);
  }
  const fit = mode === "crop" ? Math.max : Math.min;
  const scale = fit(SIZE / image.width, SIZE / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  ctx.drawImage(image, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
  const type = mode === "crop" ? "image/jpeg" : "image/png";
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), type, 0.9),
  );
  return new File([blob], mode === "crop" ? "picture.jpg" : "picture.png", { type });
}

export interface Picture {
  file: File | null;
  removed: boolean;
}

export function PictureField({
  current,
  label,
  letters,
  mode,
  onChange,
}: {
  current: string | null;
  label: string;
  letters: number;
  mode: "crop" | "fit";
  onChange: (p: Picture) => void;
}) {
  const [shown, setShown] = useState(current);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex items-center gap-4">
      <Avatar
        url={shown}
        label={label}
        letters={letters}
        className="h-16 w-16 rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-xl text-white"
      />
      <div>
        <div className="flex gap-2">
          <label className="btn-ghost cursor-pointer text-xs">
            Choose picture
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  const small = await shrink(f, mode);
                  setError(null);
                  setShown(URL.createObjectURL(small));
                  onChange({ file: small, removed: false });
                } catch {
                  setError("Could not read that picture.");
                }
              }}
            />
          </label>
          {shown && (
            <button
              type="button"
              className="btn-ghost text-xs text-neg"
              onClick={() => {
                setShown(null);
                onChange({ file: null, removed: true });
              }}
            >
              Remove
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-gray-500">PNG or JPG. It is made small automatically.</p>
        {error && <p className="text-xs text-neg">{error}</p>}
      </div>
    </div>
  );
}
