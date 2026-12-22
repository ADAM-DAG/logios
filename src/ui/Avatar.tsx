import { cn } from "@/lib/cn";
import { initials } from "@/lib/format";

/**
 * Initials avatar. People are round, automated senders (`square`) are
 * rounded squares, so you can tell a person from a service at a glance.
 */
export function Avatar({
  name,
  square,
  size = 30,
  className,
}: {
  name: string;
  square?: boolean;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
      className={cn(
        "grid shrink-0 select-none place-items-center bg-raise-3 font-semibold text-t2",
        square ? "rounded-[26%]" : "rounded-full",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
