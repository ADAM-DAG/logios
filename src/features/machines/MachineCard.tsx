import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { rise } from "@/lib/motion";
import type { Machine, SourceState } from "@/lib/types";
import { Card, Tip } from "@/ui";
import { agoText, bytes, connectionText, exact, sortServices, sortSessions, STALE_MS } from "./fmt";
import { CopyIp, DeviceIcon, OnlineState, SectionHead, ServiceRow, SessionRow, Vitals } from "./parts";

/** Traffic between the board's host and this machine. */
export function Traffic({ m }: { m: Machine }) {
  if (m.rxBytes === undefined && m.txBytes === undefined) return null;
  return (
    <Tip label={`Received ${bytes(m.rxBytes ?? 0)}, sent ${bytes(m.txBytes ?? 0)}`}>
      <span tabIndex={0} className="relative z-10 inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded tabular-nums text-t3 outline-offset-2">
        <span className="inline-flex items-center gap-0.5">
          <ArrowDown size={12} strokeWidth={1.75} aria-hidden />
          {bytes(m.rxBytes ?? 0)}
        </span>
        <span className="inline-flex items-center gap-0.5">
          <ArrowUp size={12} strokeWidth={1.75} aria-hidden />
          {bytes(m.txBytes ?? 0)}
        </span>
      </span>
    </Tip>
  );
}

function Header({ m, now, onOpen }: { m: Machine; now: number; onOpen: () => void }) {
  const conn = m.self ? "" : connectionText(m);
  return (
    <div className="group/head relative px-5 pb-4 pt-4">
      {/* The whole header opens the detail sheet; the IP and tooltips sit above it. */}
      <button
        type="button"
        data-machine-open={m.id}
        aria-label={`${m.name} details`}
        onClick={onOpen}
        className="absolute inset-0 rounded-t-xl outline-offset-[-2px] transition-colors duration-150 hover:bg-card-hover"
      />
      <div className="pointer-events-none relative flex items-center gap-2.5">
        <DeviceIcon kind={m.kind} className="text-t3" />
        <h2 className="truncate text-lg font-medium tracking-tight text-t1">{m.name}</h2>
        <span className="shrink-0 text-sm text-t3">{m.os}</span>
        <ChevronRight
          size={16}
          strokeWidth={1.5}
          aria-hidden
          className="-ml-1 shrink-0 text-t4 opacity-0 transition-opacity duration-150 group-hover/head:opacity-100 group-has-[:focus-visible]/head:opacity-100"
        />
        {m.ip && <span className="pointer-events-auto relative z-10 ml-auto shrink-0">
          <CopyIp ip={m.ip} />
        </span>}
      </div>
      <div className="pointer-events-none relative mt-1.5 flex min-w-0 items-center gap-x-3 text-sm [&_[tabindex]]:pointer-events-auto">
        <OnlineState m={m} now={now} className="relative z-10 shrink-0" />
        {(m.self || m.id === "connected-mac") && <span className="truncate text-xs text-t2">
          {m.self ? "Dashboard host" : "Mac app · private session"}
        </span>}
        {conn && (
          <>
            <span aria-hidden className="h-3 w-px shrink-0 bg-line-2" />
            <span className="shrink-0 text-t2">{conn}</span>
          </>
        )}
        {m.online && <Traffic m={m} />}
        {m.dns && (
          <span className="ml-auto min-w-0 truncate pl-2 text-xs text-t3 max-sm:hidden">
            {m.dns.split(".")[0]}
            <span className="text-t4">.{m.dns.split(".").slice(1).join(".")}</span>
          </span>
        )}
      </div>
    </div>
  );
}

function Quiet({ children }: { children: React.ReactNode }) {
  return <p className="flex min-h-10 items-center px-5 text-sm text-t3">{children}</p>;
}

export function MachineCard({
  m,
  now,
  source,
  onOpen,
  className,
}: {
  m: Machine;
  now: number;
  /** Health of this machine's own stats feed (the Mac agent), live mode only. */
  source?: SourceState;
  onOpen: () => void;
  className?: string;
}) {
  const s = m.stats;
  // An offline machine's numbers are at best as fresh as the moment it was last seen.
  const reportedAt = s ? (m.online ? s.reportedAt : Math.min(s.reportedAt, m.lastSeen ?? s.reportedAt)) : 0;
  const stale = !!s && (!m.online || now - reportedAt > (m.self || m.id === "connected-mac" ? 45000 : STALE_MS));
  const frozen = !m.online;
  const sessions = m.sessions ? sortSessions(m.sessions) : undefined;
  const services = m.services ? sortServices(m.services) : undefined;
  const down = services?.filter((x) => x.status === "down").length ?? 0;
  const lastKnown = frozen ? (m.lastSeen ? `Last known, ${agoText(m.lastSeen, now)}` : "Last known") : undefined;

  return (
    <motion.div variants={rise} className={cn("min-w-0 self-start", className)}>
      <Card flush data-machine-id={m.id} className="min-w-0 self-start gap-0 overflow-hidden">
        <Header m={m} now={now} onOpen={onOpen} />

        <section aria-label="Vitals" className="border-t border-line pb-5 pt-4">
          {s ? (
            <>
              {stale && (
                <Tip label={exact(reportedAt)}>
                  <p tabIndex={0} className={cn("-mt-0.5 mb-3.5 w-fit px-5 text-xs tabular-nums outline-offset-2", frozen ? "text-t3" : "text-warn")}>
                    Last reported {agoText(reportedAt, now)}
                  </p>
                </Tip>
              )}
              <Vitals s={s} dim={stale} />
            </>
          ) : (
            <p className="-my-1 px-5 text-sm text-t3">
              {frozen ? "Not reporting while offline" : "Not reporting"}
              {source && !source.ok && source.message && <span className="text-t4"> · {source.message}</span>}
            </p>
          )}
        </section>

        {sessions && <section aria-label="Sessions" className="border-t border-line pb-2 pt-3.5">
          <SectionHead title="Sessions" count={sessions?.length || undefined} note={sessions?.length ? lastKnown : undefined} />
          <div className={cn("mt-1.5", frozen && "opacity-50")}>
            {sessions && sessions.length > 0 ? (
              sessions.map((x) => <SessionRow key={x.id} s={x} now={now} frozen={frozen} />)
            ) : (
              <Quiet>{frozen ? "Unknown while offline" : "No active sessions"}</Quiet>
            )}
          </div>
        </section>}

        {!!services?.length && <section aria-label="Services" className="border-t border-line pb-2 pt-3.5">
          <SectionHead
            title="Services"
            count={services?.length || undefined}
            note={
              frozen
                ? services?.length
                  ? lastKnown
                  : undefined
                : down > 0
                  ? <span className="text-bad">{down} down</span>
                  : services?.length
                    ? "All up"
                    : undefined
            }
          />
          <div className={cn("mt-1.5", frozen && "opacity-50")}>
            {services && services.length > 0 ? (
              services.map((x) => <ServiceRow key={x.id} svc={x} frozen={frozen} />)
            ) : (
              <Quiet>No services reported</Quiet>
            )}
          </div>
        </section>}
      </Card>
    </motion.div>
  );
}
