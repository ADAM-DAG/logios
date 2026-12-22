import { providerById, providerOrder } from "@/lib/providers";
import type { Subscription } from "@/lib/types";

export interface Series {
  key: string;
  name: string;
  color: string;
}

/** Neutral fills for providers we know nothing about. */
const NEUTRALS = ["rgb(255 255 255 / 0.55)", "rgb(255 255 255 / 0.34)", "rgb(255 255 255 / 0.2)"];

const prettify = (key: string) => {
  const s = key.replace(/^custom:/, "").replace(/[-_]+/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : key;
};

/**
 * One chart series per provider key. Name and colour come from the user's
 * subscriptions first, then the provider catalog, then a neutral. Ordered by
 * `providerOrder` so stacks never reshuffle.
 */
export function providerSeries(keys: Iterable<string>, subscriptions: Subscription[]): Series[] {
  const sorted = [...new Set(keys)].sort((a, b) => providerOrder(a) - providerOrder(b) || a.localeCompare(b));
  let neutral = 0;
  return sorted.map((key) => {
    const sub = subscriptions.find((s) => s.provider === key);
    if (sub) return { key, name: sub.name, color: sub.color };
    const preset = providerById(key);
    if (preset) return { key, name: preset.name, color: preset.color };
    return { key, name: prettify(key), color: NEUTRALS[neutral++ % NEUTRALS.length] };
  });
}
