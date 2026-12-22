/**
 * A round ceiling for an axis with gridlines at 0, half and max, so both
 * labelled values read cleanly (10M / 5M, 12M / 6M, 50 / 25).
 */
export function niceMax(raw: number) {
  if (!(raw > 0)) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const step of [1, 1.2, 1.5, 2, 3, 4, 5, 6, 8, 10]) {
    if (step * pow >= raw) return Math.round(step * pow * 1e6) / 1e6;
  }
  return 10 * pow;
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
