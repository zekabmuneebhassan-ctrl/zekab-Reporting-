export function money(n: number | null | undefined): string {
  const v = n ?? 0;
  return v.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function int(n: number | null | undefined): string {
  return (n ?? 0).toLocaleString("en-US");
}

/**
 * Percentage change from `prev` to `curr`.
 * Returns null when there is no valid baseline (prev missing) so callers can show
 * "no data yet" instead of a misleading 0% — see acceptance check #4.
 */
export function pctChange(
  curr: number | null | undefined,
  prev: number | null | undefined,
): number | null {
  if (prev === null || prev === undefined) return null;
  if (prev === 0) return curr && curr !== 0 ? null : 0;
  return (((curr ?? 0) - prev) / Math.abs(prev)) * 100;
}

export function fmtPct(p: number | null): string {
  if (p === null) return "—";
  const sign = p > 0 ? "+" : "";
  return `${sign}${p.toFixed(1)}%`;
}

export function fmtDate(d: string | Date): string {
  const date = typeof d === "string" ? new Date(d + "T00:00:00") : d;
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
}

/** YYYY-MM-DD in local time (avoids UTC off-by-one from toISOString). */
export function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * The newest date that can be typed in by hand: yesterday. "Today" is judged by
 * Pakistan time, because the live server's own clock runs on UTC.
 */
export function lastEntryDate(now: Date = new Date()): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(now);
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/*
 * Engagement time is typed as minutes:seconds and stored as whole seconds, in
 * the database column that was first meant for active users.
 */
export function fmtTime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "";
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** "2:07" (or "2.07") gives 127, an empty box gives null, anything else undefined. */
export function parseTime(text: string): number | null | undefined {
  const s = text.trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,4}):([0-5]?\d)$/) ?? s.match(/^(\d{1,4})\.([0-5]\d)$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}

export function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
}
