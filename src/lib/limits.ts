import type { LimitWindow, Subscription } from "./types";

export interface Pace {
  /** How far through the window we are, 0..1. This is where usage "should" be. */
  elapsed: number;
  /** Using faster than the window allows. */
  ahead: boolean;
  /** When the limit will be hit at the current rate, if that is before the reset. */
  runsOutAt?: number;
}

/** Compare how much of a limit is used against how much of its window has passed. */
export function paceOf(w: LimitWindow, now = Date.now()): Pace {
  // Not started yet: nothing used, no clock running.
  if (!w.resetsAt) return { elapsed: 0, ahead: false };
  const length = w.hours * 3600e3;
  const start = w.resetsAt - length;
  const elapsed = Math.min(1, Math.max(0, (now - start) / length));
  if (w.used <= 0 || elapsed <= 0) return { elapsed, ahead: false };
  const rate = w.used / (now - start); // fraction per ms
  const runsOutAt = now + (1 - w.used) / rate;
  // A little slack so being 1% over pace doesn't raise a warning.
  // Don't judge pace in the first tenth of a window (one burst right after a
  // reset looks alarming and means nothing), or once the limit is already hit.
  const ahead = elapsed >= 0.1 && w.used < 1 && w.used > elapsed + 0.05 && runsOutAt < w.resetsAt;
  return { elapsed, ahead, runsOutAt: ahead ? runsOutAt : undefined };
}

/** The window closest to its limit across all active subscriptions. */
export function tightestWindow(subs: Subscription[]) {
  let best: { sub: Subscription; window: LimitWindow } | undefined;
  for (const sub of subs) {
    if (sub.paused) continue;
    for (const window of sub.windows) {
      if (!best || window.used > best.window.used) best = { sub, window };
    }
  }
  return best;
}
