import { motion } from "motion/react";
import { useId } from "react";
import { cn } from "@/lib/cn";
import { spring } from "@/lib/motion";

export interface SegmentedItem<T extends string> {
  value: T;
  label: string;
  count?: number;
}

/**
 * Row of text tabs with a pill that slides to the active one.
 * Used for the main nav and for sub-tabs like Need you / FYI / Handled.
 */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
  onIntent,
  size = "md",
  className,
}: {
  items: SegmentedItem<T>[];
  value: T;
  onChange: (value: T) => void;
  onIntent?: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
}) {
  const id = useId();
  return (
    <div role="tablist" className={cn("flex items-center gap-0.5", className)}>
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            role="tab"
            aria-selected={active}
            onFocus={() => onIntent?.(item.value)}
            onPointerEnter={() => onIntent?.(item.value)}
            onClick={() => onChange(item.value)}
            className={cn(
              "relative rounded-md font-medium transition-colors duration-150",
              size === "md" ? "h-[30px] px-3.5 text-sm" : "h-7 px-2.5 text-sm",
              active ? "text-t1" : "text-t3 hover:text-t1",
            )}
          >
            {active && (
              <motion.span
                layoutId={`seg-${id}`}
                className="absolute inset-0 rounded-md bg-fill"
                transition={spring.snappy}
              />
            )}
            <span className="relative">
              {item.label}
              {item.count !== undefined && (
                <span className={cn("ml-1.5 font-normal tabular-nums", active ? "text-t3" : "text-t4")}>
                  {item.count}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
