import { useRef } from "react";
import { cn } from "@/lib/cn";
import type { Machine } from "@/lib/types";
import { Sheet } from "@/ui";
import { agoText, bytes, connectionText, cpuOf, exact, keyExpiry, sortServices, sortSessions, uptime, usedOf } from "./fmt";
import { CopyIp, OnlineState, ServiceRow, SessionRow } from "./parts";

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Everything known about one machine. Keeps the last machine while it slides out. */
export function MachineSheet({
  machine,
  now,
  onOpenChange,
}: {
  machine: Machine | undefined;
  now: number;
  onOpenChange: (open: boolean) => void;
}) {
  const last = useRef<Machine | undefined>(undefined);
  if (machine) last.current = machine;
  const m = last.current;
  const s = m?.stats;
  const key = m?.keyExpiry ? keyExpiry(m.keyExpiry, now) : undefined;
  const frozen = !!m && !m.online;

  return (
    <Sheet open={!!machine} onOpenChange={onOpenChange} title={m?.name ?? ""} width={480}>
      {m && (
        <div className="pb-6 pt-5" data-machine-sheet={m.id}>
          <div className="px-5 text-sm">
            <OnlineState m={m} now={now} />
          </div>

          <dl className="mx-5 mt-5 grid grid-cols-[128px_minmax(0,1fr)] border-t border-line text-sm">
            <Field label="Tailscale IP">
              <CopyIp ip={m.ip} className="mx-0 -ml-1.5" />
            </Field>
            {m.dns && <Field label="MagicDNS">{m.dns}</Field>}
            <Field label="OS">{m.os}</Field>
            {connectionText(m) && <Field label="Connection">{connectionText(m)}</Field>}
            {(m.rxBytes !== undefined || m.txBytes !== undefined) && (
              <Field label="Traffic">
                {bytes(m.rxBytes ?? 0)} in<span className="text-t3">, </span>
                {bytes(m.txBytes ?? 0)} out
              </Field>
            )}
            {m.tailscale && <Field label="Tailscale">{m.tailscale}</Field>}
            {key && (
              <Field label="Node key">
                <span className={cn(key.tone === "bad" ? "text-bad" : key.tone === "warn" ? "text-warn" : undefined)}>{key.text}</span>
              </Field>
            )}
            {m.exitNode && <Field label="Exit node">Offered</Field>}
            {!m.online && m.lastSeen && <Field label="Last seen">{exact(m.lastSeen)}</Field>}
          </dl>

          {s && (
            <>
              <h3 className="mt-8 px-5 text-sm font-medium">System</h3>
              <dl className="mx-5 mt-2 grid grid-cols-[128px_minmax(0,1fr)] border-t border-line text-sm">
                <Field label="Reported">
                  {exact(s.reportedAt)}
                  <span className="text-t3"> · {agoText(s.reportedAt, now)}</span>
                </Field>
                <Field label="Uptime">{uptime(s.uptimeSec)}</Field>
                <Field label="CPU">
                  {pct(cpuOf(s))}
                  <span className="text-t3"> · {s.cores} cores</span>
                </Field>
                <Field label="Load">
                  {s.load.map((n) => n.toFixed(2)).join("  ")}
                  <span className="text-t3"> · 1, 5, 15 min</span>
                </Field>
                <Field label="Memory">
                  {usedOf(s.memUsed, s.memTotal)}
                  <span className="text-t3"> · {pct(s.memUsed / s.memTotal)}</span>
                </Field>
                <Field label="Disk">
                  {usedOf(s.diskUsed, s.diskTotal)}
                  <span className="text-t3"> · {pct(s.diskUsed / s.diskTotal)}</span>
                </Field>
                {s.battery && (
                  <Field label="Battery">
                    {s.battery.percent}%<span className="text-t3"> · {s.battery.charging ? (s.battery.percent >= 100 ? "On power" : "Charging") : "On battery"}</span>
                  </Field>
                )}
                {s.tempC !== undefined && <Field label="Temperature">{Math.round(s.tempC)} °C</Field>}
              </dl>
            </>
          )}

          {m.sessions && m.sessions.length > 0 && (
            <>
              <h3 className="mt-8 flex items-center gap-2 px-5 text-sm font-medium">
                Sessions <span className="font-normal tabular-nums text-t3">{m.sessions.length}</span>
              </h3>
              <div className={cn("mt-1.5", frozen && "opacity-50")}>
                {sortSessions(m.sessions).map((x) => (
                  <SessionRow key={x.id} s={x} now={now} frozen={frozen} />
                ))}
              </div>
            </>
          )}

          {m.services && m.services.length > 0 && (
            <>
              <h3 className="mt-8 flex items-center gap-2 px-5 text-sm font-medium">
                Services <span className="font-normal tabular-nums text-t3">{m.services.length}</span>
              </h3>
              <div className={cn("mt-1.5", frozen && "opacity-50")}>
                {sortServices(m.services).map((x) => (
                  <ServiceRow key={x.id} svc={x} frozen={frozen} />
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="flex h-10 items-center border-b border-line text-t3">{label}</dt>
      <dd className="flex h-10 min-w-0 items-center truncate whitespace-pre border-b border-line tabular-nums text-t1">{children}</dd>
    </>
  );
}
