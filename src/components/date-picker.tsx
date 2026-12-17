"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { leaveSafely } from "@/lib/unsaved";

/**
 * Navigates to ?date=YYYY-MM-DD on the current route. When `min` is given, dates
 * outside `min`..`max` are never opened.
 */
export function DatePicker({ value, min, max }: { value: string; min?: string; max?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // What is in the box, which can be a half-typed year before it is a usable date.
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);

  return (
    <input
      type="date"
      className="input w-auto"
      value={min ? text : value}
      min={min}
      max={max}
      onBlur={() => setText(value)}
      onChange={(e) => {
        const day = e.target.value;
        setText(day);
        if (min && (day < min || (max && day > max))) return;
        const next = new URLSearchParams(params);
        next.set("date", day);
        leaveSafely(() => router.push(`${pathname}?${next.toString()}`));
      }}
    />
  );
}

/** Navigates to ?month=YYYY-MM. */
export function MonthPicker({
  value,
  options,
}: {
  value: string;
  options: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const opts = options.includes(value) ? options : [value, ...options];

  return (
    <select
      className="input w-auto"
      value={value}
      onChange={(e) => router.push(`${pathname}?month=${e.target.value}`)}
    >
      {opts.map((m) => (
        <option key={m} value={m}>
          {m}
        </option>
      ))}
    </select>
  );
}
