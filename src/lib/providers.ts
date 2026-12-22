import type { LimitWindow, Subscription } from "./types";

/**
 * Catalog of AI subscriptions the board knows about. Adding a provider or a
 * plan here is all it takes for it to show up in the "Add subscription" flow.
 * Anything not listed can still be added as a custom subscription.
 *
 * Colours are a colour-blind-checked set for a black background; charts stack
 * providers in catalog order, so keep the order stable.
 */
export interface PlanPreset {
  id: string;
  name: string;
  /** Monthly list price in USD. A starting point; the user can edit it. */
  price?: number;
  windows: { label: string; hours: number }[];
}

export interface ProviderPreset {
  id: string;
  name: string;
  by: string;
  color: string;
  plans: PlanPreset[];
}

const SESSION_WEEKLY = [
  { label: "Session", hours: 5 },
  { label: "Weekly", hours: 168 },
];
const MONTHLY = [{ label: "Monthly", hours: 720 }];

export const PROVIDERS: ProviderPreset[] = [
  {
    id: "claude",
    name: "Claude",
    by: "Anthropic",
    color: "#e76624",
    plans: [
      { id: "pro", name: "Pro", price: 20, windows: SESSION_WEEKLY },
      { id: "max-5x", name: "Max 5×", price: 100, windows: SESSION_WEEKLY },
      { id: "max-20x", name: "Max 20×", price: 200, windows: SESSION_WEEKLY },
    ],
  },
  {
    id: "gemini",
    name: "Gemini",
    by: "Google",
    color: "#338ced",
    plans: [
      { id: "antigravity", name: "Antigravity", windows: [{ label: "5-hour quota", hours: 5 }] },
      { id: "ai-pro", name: "AI Pro", price: 20, windows: [{ label: "Daily", hours: 24 }] },
      { id: "ai-ultra", name: "AI Ultra", price: 250, windows: [{ label: "Daily", hours: 24 }] },
    ],
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    by: "OpenAI",
    color: "#00a888",
    plans: [
      { id: "plus", name: "Plus", price: 20, windows: SESSION_WEEKLY },
      { id: "pro", name: "Pro", price: 200, windows: SESSION_WEEKLY },
    ],
  },
  {
    id: "cursor",
    name: "Cursor",
    by: "Anysphere",
    color: "#9887ef",
    plans: [
      { id: "pro", name: "Pro", price: 20, windows: MONTHLY },
      { id: "ultra", name: "Ultra", price: 200, windows: MONTHLY },
    ],
  },
  {
    id: "copilot",
    name: "Copilot",
    by: "GitHub",
    color: "#e24d8b",
    plans: [
      { id: "pro", name: "Pro", price: 10, windows: MONTHLY },
      { id: "pro-plus", name: "Pro+", price: 39, windows: MONTHLY },
    ],
  },
];

/** Colours handed to custom subscriptions, in order. */
export const CUSTOM_COLORS = ["#d28e05", "#0aac23", "#eb6263"];

export const providerById = (id: string) => PROVIDERS.find((p) => p.id === id);

/** Stable chart order: catalog order first, custom providers after. */
export function providerOrder(id: string) {
  const i = PROVIDERS.findIndex((p) => p.id === id);
  return i === -1 ? PROVIDERS.length : i;
}

const uid = () => Math.random().toString(36).slice(2, 9);

export function makeWindows(defs: { label: string; hours: number }[], now = Date.now()): LimitWindow[] {
  return defs.map((d) => ({
    id: uid(),
    label: d.label,
    hours: d.hours,
    used: 0,
    resetsAt: now + d.hours * 3600e3,
  }));
}

/** Build a new subscription from a catalog provider + plan. */
export function subscriptionFromPreset(providerId: string, planId: string, now = Date.now()): Subscription {
  const provider = providerById(providerId)!;
  const plan = provider.plans.find((p) => p.id === planId) ?? provider.plans[0];
  return {
    id: uid(),
    provider: provider.id,
    name: provider.name,
    plan: plan.name,
    color: provider.color,
    price: plan.price,
    renewsAt: now + 30 * 24 * 3600e3,
    windows: makeWindows(plan.windows, now),
  };
}
