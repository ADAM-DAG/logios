import { motion } from "motion/react";
import { spring } from "@/lib/motion";

export interface HBarItem {
  key: string;
  label: string;
  value: number;
}

/** Horizontal bars: label, bar, value and share. Bars grow in from the left. */
export function HBars({ items, format }: { items: HBarItem[]; format: (n: number) => string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const total = items.reduce((a, i) => a + i.value, 0) || 1;
  return (
    <ul className="flex flex-col">
      {items.map((item, i) => (
        <li
          key={item.key}
          className="group grid h-9 grid-cols-[minmax(0,136px)_minmax(0,1fr)_48px_36px] items-center gap-3 text-sm max-sm:grid-cols-[minmax(0,104px)_minmax(0,1fr)_44px]"
        >
          <span className="truncate text-t2 transition-colors duration-150 group-hover:text-t1">{item.label}</span>
          <span className="relative h-1.5">
            <motion.span
              className="absolute inset-y-0 left-0 origin-left rounded-r-[3px] bg-white/80 transition-colors duration-150 group-hover:bg-white"
              style={{ width: `${Math.max(0.6, (item.value / max) * 100)}%` }}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ ...spring.data, delay: 0.12 + i * 0.05 }}
            />
          </span>
          <span className="text-right tabular-nums text-t1">{format(item.value)}</span>
          <span className="text-right tabular-nums text-t3 max-sm:hidden">{Math.round((item.value / total) * 100)}%</span>
        </li>
      ))}
    </ul>
  );
}
