import { motion, type HTMLMotionProps } from "motion/react";
import { forwardRef } from "react";
import { cn } from "@/lib/cn";
import { spring } from "@/lib/motion";
import { Tip } from "./Tip";

export interface IconButtonProps extends Omit<HTMLMotionProps<"button">, "children"> {
  /** Accessible name; also shown as the tooltip. */
  label: string;
  /** Keyboard shortcut shown in the tooltip, e.g. "E" or "⌘K". */
  shortcut?: string;
  active?: boolean;
  children: React.ReactNode;
}

/** Square 30px icon button with a tooltip. Icons inside should be 16px. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, shortcut, active, className, children, type = "button", ...rest },
  ref,
) {
  return (
    <Tip label={label} shortcut={shortcut}>
      <motion.button
        ref={ref}
        type={type}
        aria-label={label}
        whileTap={{ scale: 0.92 }}
        transition={spring.snappy}
        className={cn(
          "grid size-[30px] shrink-0 place-items-center rounded-md transition-colors duration-150",
          active ? "bg-fill text-t1" : "text-t3 hover:bg-fill hover:text-t1",
          className,
        )}
        {...rest}
      >
        {children}
      </motion.button>
    </Tip>
  );
});
