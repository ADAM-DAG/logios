const M = 60e3;
const H = 60 * M;
const D = 24 * H;

/** "now", "2m", "3h", "4d" */
export function ago(ms: number, now = Date.now()) {
  const d = Math.max(0, now - ms);
  if (d < 90e3) return "now";
  if (d < H) return `${Math.round(d / M)}m`;
  if (d < D) return `${Math.round(d / H)}h`;
  return `${Math.round(d / D)}d`;
}

/** "21:30" */
export function clock(ms: number) {
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** Mail-list time: "08:41" today, "Thu" this week, "12 Nov" before that. */
export function mailTime(ms: number, now = Date.now()) {
  const a = new Date(ms);
  const b = new Date(now);
  if (a.toDateString() === b.toDateString()) return clock(ms);
  if (now - ms < 6 * D) return a.toLocaleDateString("en-GB", { weekday: "short" });
  return a.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** When something happens next: "21:30" if today, else "Mon 09:00". */
export function when(ms: number, now = Date.now()) {
  const a = new Date(ms);
  if (a.toDateString() === new Date(now).toDateString()) return clock(ms);
  if (ms - now < 7 * D) return `${a.toLocaleDateString("en-GB", { weekday: "short" })} ${clock(ms)}`;
  return a.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** "14 Nov" */
export function dayLabel(ms: number) {
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** 3_800_000 -> "3.8M", 920_000 -> "920K" */
export function tokens(n: number) {
  if (n >= 1e9) return `${trim(n / 1e9)}B`;
  if (n >= 1e6) return `${trim(n / 1e6)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
  return String(Math.round(n));
}
const trim = (n: number) => (n >= 100 ? Math.round(n).toString() : n.toFixed(1).replace(/\.0$/, ""));

export function percent(fraction: number) {
  return `${Math.round(fraction * 100)}%`;
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export function money(n: number, currency = "$") {
  return `${currency}${n.toLocaleString("en-US")}`;
}
