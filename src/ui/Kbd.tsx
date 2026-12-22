import { cn } from "@/lib/cn";

/** Keyboard key hint. */
export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] bg-fill px-1 font-sans text-2xs font-medium text-t3",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
