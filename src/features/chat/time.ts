import { clock } from "@/lib/format";

const DAY = 24 * 3600e3;

/** "Today 15:20", "Yesterday 09:10", "Mon 15:20", "12 Nov 15:20". */
export function separatorLabel(at: number, now = Date.now()) {
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const time = clock(at);
  if (at >= startOfToday) return `Today ${time}`;
  if (at >= startOfToday - DAY) return `Yesterday ${time}`;
  const d = new Date(at);
  if (at >= startOfToday - 6 * DAY) return `${d.toLocaleDateString("en-GB", { weekday: "short" })} ${time}`;
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ${time}`;
}
