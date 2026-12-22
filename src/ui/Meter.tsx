import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { spring } from "@/lib/motion";

/**
 * Thin progress bar for a usage limit.
 * `pace` (0..1) draws a tick where usage would be if spent evenly.
 */
export function Meter({
  value,
  pace,
  tone = "default",
  className,
}: {
  value: number;
  pace?: number;
  tone?: "default" | "warn" | "bad";
  className?: string;
}) {
  const v = Math.min(1, Math.max(0, value));
  return (
    <div
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
      className={cn("relative h-1 rounded-full bg-fill", className)}
    >
      <motion.div
        className={cn(
          "absolute inset-y-0 left-0 w-full origin-left rounded-full",
          tone === "bad" ? "bg-bad" : tone === "warn" ? "bg-warn" : "bg-t1",
        )}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: v }}
        transition={spring.data}
      />
      {pace !== undefined && pace > 0.01 && pace < 0.99 && (
        <span
          aria-hidden
          className="absolute top-1/2 h-2.5 w-[1.5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-t3"
          style={{ left: `${pace * 100}%` }}
        />
      )}
    </div>
  );
}
