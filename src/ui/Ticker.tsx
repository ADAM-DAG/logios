import { animate, useMotionValue, useMotionValueEvent, useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { easeOut } from "@/lib/motion";

/**
 * A number that counts to its value: up from zero on first mount, then
 * rolls to each new value. Pass `format` for units ("3.8M", "62%").
 */
export function Ticker({
  value,
  format = (n) => Math.round(n).toLocaleString("en-US"),
  className,
}: {
  value: number;
  format?: (n: number) => string;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const mv = useMotionValue(reduce ? value : 0);
  const fmt = useRef(format);
  fmt.current = format;

  useEffect(() => {
    if (reduce) {
      mv.set(value);
      return;
    }
    const controls = animate(mv, value, { duration: 0.7, ease: easeOut });
    return () => controls.stop();
  }, [value, reduce, mv]);

  useMotionValueEvent(mv, "change", (v) => {
    if (ref.current) ref.current.textContent = fmt.current(v);
  });

  return (
    <span ref={ref} className={cn("tabular-nums", className)}>
      {format(mv.get())}
    </span>
  );
}
