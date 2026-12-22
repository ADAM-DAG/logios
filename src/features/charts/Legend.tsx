import { cn } from "@/lib/cn";
import { ProviderIcon, hasProviderMark } from "@/ui/ProviderIcon";
import type { Series } from "./series";

/**
 * Series names with swatches. Hovering a name brings that series forward in
 * the chart it belongs to (`onFocus`).
 */
export function Legend({
  series,
  focus,
  onFocus,
  className,
}: {
  series: Series[];
  focus?: string | null;
  onFocus?: (key: string | null) => void;
  className?: string;
}) {
  return (
    <ul className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-t2", className)}>
      {series.map((s) => (
        <li
          key={s.key}
          onPointerEnter={(e) => e.pointerType === "mouse" && onFocus?.(s.key)}
          onPointerLeave={() => onFocus?.(null)}
          className={cn(
            "flex h-5 cursor-default items-center gap-1.5 transition-opacity duration-150",
            focus && focus !== s.key && "opacity-40",
          )}
        >
          <Swatch color={s.color} provider={s.key} />
          {s.name}
        </li>
      ))}
    </ul>
  );
}

export function Swatch({ color, provider, className }: { color: string; provider?: string; className?: string }) {
  if (hasProviderMark(provider)) return <ProviderIcon provider={provider} color={color} className={cn("size-3", className)} />;
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-[2px]", className)} style={{ background: color }} />;
}
