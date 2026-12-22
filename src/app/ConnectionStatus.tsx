import { WifiOff } from "lucide-react";
import { useStore } from "@/lib/store";
import { Button } from "@/ui";

export function ConnectionStatus() {
  const failed = useStore((s) => s.syncError);
  const last = useStore((s) => s.lastSync);
  const busy = useStore((s) => s.refreshing);
  const retry = useStore((s) => s.refresh);
  if (!failed) return null;
  return (
    <div
      role="alert"
      className="flex items-center justify-center gap-3 border-b border-line px-4 py-2 text-sm text-warn"
    >
      <WifiOff size={16} className="shrink-0" />
      <span>
        Server unreachable.{" "}
        {last
          ? "Showing data from " + new Date(last).toLocaleTimeString() + "."
          : "Reconnecting…"}
      </span>
      <Button disabled={busy} onClick={() => void retry()}>
        {busy ? "Retrying…" : "Retry now"}
      </Button>
    </div>
  );
}
