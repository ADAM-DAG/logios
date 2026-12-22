import { useEffect, useState } from "react";
import { CUSTOM_COLORS, makeWindows, providerById, type PlanPreset } from "@/lib/providers";
import { money } from "@/lib/format";
import type { LimitWindow, Subscription } from "@/lib/types";

/** Current time, refreshed on an interval so pace and reset labels stay true. */
export function useNow(every = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(t);
  }, [every]);
  return now;
}

/** "of the week", used in "50% of the week gone". */
export function spanName(hours: number) {
  if (hours <= 6) return "the session";
  if (hours === 24) return "the day";
  if (hours === 168) return "the week";
  if (hours >= 672 && hours <= 744) return "the month";
  return "the window";
}

export type Tone = "default" | "warn" | "bad";
export const toneOf = (used: number): Tone => (used >= 1 ? "bad" : used >= 0.9 ? "warn" : "default");

/** Windows a custom subscription can have. */
export const WINDOW_CHOICES = [
  { label: "Session", short: "Session 5h", hours: 5 },
  { label: "Daily", short: "Daily", hours: 24 },
  { label: "Weekly", short: "Weekly", hours: 168 },
  { label: "Monthly", short: "Monthly", hours: 720 },
] as const;

export const isCustom = (sub: Subscription) => sub.provider.startsWith("custom:");

export const slug = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "custom";

/** Next custom colour nobody is using yet (wraps round when all are taken). */
export function nextCustomColor(subs: Subscription[]) {
  const used = new Set(subs.map((s) => s.color.toLowerCase()));
  return CUSTOM_COLORS.find((c) => !used.has(c.toLowerCase())) ?? CUSTOM_COLORS[subs.filter(isCustom).length % CUSTOM_COLORS.length];
}

/** The catalog plan a subscription is on, matched by name. */
export function currentPlan(sub: Subscription): PlanPreset | undefined {
  return providerById(sub.provider)?.plans.find((p) => p.name === sub.plan);
}

/**
 * Rebuild windows for a new plan, keeping usage and reset time for windows
 * that exist on both plans so an upgrade doesn't zero the meters.
 */
export function windowsForPlan(current: LimitWindow[], defs: { label: string; hours: number }[]): LimitWindow[] {
  const fresh = makeWindows(defs);
  return fresh.map((w) => {
    const old = current.find((o) => o.label === w.label);
    return old ? { ...w, id: old.id, used: old.used, resetsAt: old.resetsAt } : w;
  });
}

export const priceLabel = (n: number) => money(Number.isInteger(n) ? n : Number(n.toFixed(2)));

/** yyyy-mm-dd in local time, for <input type="date">. */
export function toDateInput(ms?: number) {
  if (!ms) return "";
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function fromDateInput(v: string) {
  if (!v) return undefined;
  const [y, m, d] = v.split("-").map(Number);
  return new Date(y, m - 1, d, 12).getTime();
}

/**
 * The control that opened the sheet. Sheet's exit animation unmounts the
 * dialog after Radix tries to restore focus, so the sheet does it itself.
 */
export const sheetOrigin: { el: HTMLElement | null } = { el: null };
