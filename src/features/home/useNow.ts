import { useEffect, useState } from "react";

/** Current time, refreshed on an interval so relative durations stay true. */
export function useNow(every = 30e3) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(t);
  }, [every]);
  return now;
}

/** Elapsed time for a running thread: "<1m", "41m", "1h 12m", "2d 3h". */
export function duration(ms: number) {
  const m = Math.floor(Math.max(0, ms) / 60e3);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}
