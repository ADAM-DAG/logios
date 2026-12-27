import { useMemo } from "react";
import { ago } from "@/lib/format";
import { useStore } from "@/lib/store";
import type { Machine } from "@/lib/types";
import { Card, CardHeader, Meter } from "@/ui";
import { SourceNote, useSourceDown } from "./sources";

/** One useful line per machine: what it is doing, or how long it has been gone. */
function lineFor(m: Machine) {
  if (!m.online) return m.lastSeen ? `Last seen ${ago(m.lastSeen)} ago` : "Not seen yet";
  const parts: string[] = [];
  const sessions = m.sessions?.length ?? 0;
  const running = m.sessions?.filter((s) => s.status === "running").length ?? 0;
  if (running > 0) parts.push(`${running} running`);
  else if (sessions > 0) parts.push(`${sessions} session${sessions === 1 ? "" : "s"}, idle`);
  else if (m.sessions) parts.push("Idle");
  else parts.push(m.os);
  const down = m.services?.filter((s) => s.status === "down").length ?? 0;
  if (down > 0) parts.push(`${down} service${down === 1 ? "" : "s"} down`);
  if (m.stats?.battery && !m.stats.battery.charging) parts.push(`battery ${m.stats.battery.percent}%`);
  return parts.join(" · ");
}

const tone = (v: number) => (v >= 0.92 ? "bad" : v >= 0.8 ? "warn" : "default");

/** CPU, memory and disk as three tiny labelled meters. */
function Vitals({ m }: { m: Machine }) {
  const s = m.stats;
  if (!m.online || !s) return null;
  const items = [
    { label: "CPU", value: s.cpuFraction ?? Math.min(1, s.load[0] / Math.max(1, s.cores)) },
    { label: "Memory", value: s.memTotal ? s.memUsed / s.memTotal : 0 },
    { label: "Disk", value: s.diskTotal ? s.diskUsed / s.diskTotal : 0 },
  ];
  return (
    <span className="mt-2.5 grid w-full grid-cols-3 gap-3">
      {items.map((i) => (
        <span key={i.label} className="min-w-0">
          <span className="mb-1.5 flex items-baseline justify-between text-2xs text-t3">
            {i.label}
            <span className="tabular-nums text-t2">{Math.round(i.value * 100)}%</span>
          </span>
          <Meter value={i.value} tone={tone(i.value)} className="h-[3px]" />
        </span>
      ))}
    </span>
  );
}

/** Compact summary of the two machines the board watches. The Machines tab has the rest. */
export function Machines() {
  const machines = useStore((s) => s.machines);
  const go = useStore((s) => s.go);
  const down = useSourceDown("tailscale");
  const { primary, othersOnline, others } = useMemo(() => {
    const primary = machines.filter((m) => m.primary);
    const rest = machines.filter((m) => !m.primary);
    return { primary, others: rest.length, othersOnline: rest.filter((m) => m.online).length };
  }, [machines]);

  return (
    <Card flush role="region" aria-label="Machines" className="overflow-hidden" data-card="machines">
      <CardHeader
        title="Machines"
        action={down ? <SourceNote id="tailscale" /> : undefined}
        className="box-content px-5 pb-1.5 pt-5 max-sm:px-4"
      />
      <ul className="pb-2">
        {primary.length === 0 && <li className="flex h-10 items-center px-5 text-sm text-t3 max-sm:px-4">No machines yet.</li>}
        {primary.map((m) => {
          const issues = m.online && (m.services?.some((s) => s.status === "down") ?? false);
          return (
            <li key={m.id}>
              <button
                type="button"
                data-machine-id={m.id}
                onClick={() => go("machines")}
                className="group flex w-full flex-col px-5 py-2.5 text-left transition-colors duration-150 hover:bg-card-hover focus-visible:outline-offset-[-2px] max-sm:px-4"
              >
                <span className="flex h-5 w-full min-w-0 items-center gap-2 text-sm">
                  <span className="min-w-0 truncate font-medium text-t1">{m.name}</span>
                  <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-t3">
                    <span aria-hidden className={`size-1.5 rounded-full ${m.online ? "bg-ok" : "bg-t4"}`} />
                    {m.online ? "Online" : "Offline"}
                  </span>
                </span>
                <span className={`mt-0.5 truncate text-xs tabular-nums ${issues ? "text-t2" : "text-t3"}`}>{lineFor(m)}</span>
                <Vitals m={m} />
              </button>
            </li>
          );
        })}
        {others > 0 && (
          <li>
            <button
              type="button"
              data-machines-others
              onClick={() => go("machines")}
              className="flex h-9 w-full items-center px-5 text-left text-xs text-t3 transition-colors duration-150 hover:bg-card-hover hover:text-t2 max-sm:px-4"
            >
              {othersOnline === 0
                ? `${others} other device${others === 1 ? "" : "s"}, none online`
                : `${othersOnline} other device${othersOnline === 1 ? "" : "s"} online`}
            </button>
          </li>
        )}
      </ul>
    </Card>
  );
}
