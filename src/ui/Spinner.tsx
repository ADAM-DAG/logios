import { cn } from "@/lib/cn";

/** Small ring spinner for "running" states. */
export function Spinner({ size = 12, className }: { size?: number; className?: string }) {
  return (
    <span
      role="status"
      aria-label="Running"
      style={{ width: size, height: size }}
      className={cn(
        "inline-block shrink-0 animate-spin rounded-full border-[1.5px] border-white/20 border-t-white/90 [animation-duration:.9s]",
        className,
      )}
    />
  );
}
