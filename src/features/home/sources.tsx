import type { SourceId } from "@/lib/types";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/cn";

const NAMES: Record<SourceId, string> = {
  mail: "Logios",
  hermes: "Hermes",
  t3: "T3 Code",
  tailscale: "Tailscale",
  mac: "The Mac",
};

/** The feed's state when it is reporting a problem (live mode only), else undefined. */
export function useSourceDown(id: SourceId) {
  return useStore((s) => (s.live && s.sources[id] && !s.sources[id]!.ok ? s.sources[id] : undefined));
}

/** One quiet line where a feed's data would be: "T3 Code isn't reporting". */
export function SourceNote({ id, className }: { id: SourceId; className?: string }) {
  const down = useSourceDown(id);
  if (!down) return null;
  return (
    <p data-source-down={id} title={down.message} className={cn("flex items-center gap-2 text-sm text-t3", className)}>
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warn" />
      {NAMES[id]} isn't reporting
    </p>
  );
}
