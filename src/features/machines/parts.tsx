import { ArrowUpRight, Code, Laptop, Monitor, Server, Smartphone, SquareTerminal } from "lucide-react";
import { cn } from "@/lib/cn";
import { useStore } from "@/lib/store";
import type { Machine, MachineStats, Service, Session } from "@/lib/types";
import { Mark, Meter, Spinner, Ticker, Tip } from "@/ui";
import { agoText, copyText, cpuOf, elapsed, exact, toneOf, uptime, usedOf } from "./fmt";

/* ---------------- Small atoms ---------------- */

export function Dot({ tone, className }: { tone: "ok" | "warn" | "bad" | "off"; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-[7px] shrink-0 rounded-full",
        tone === "ok" ? "bg-ok" : tone === "warn" ? "bg-warn" : tone === "bad" ? "bg-bad" : "bg-t4",
        className,
      )}
    />
  );
}

/** "● Online" or "● Offline · last seen 3d ago". */
export function OnlineState({ m, now, className }: { m: Machine; now: number; className?: string }) {
  if (m.online)
    return (
      <span className={cn("inline-flex items-center gap-2", className)}>
        <Dot tone="ok" />
        <span className="text-t1">Online</span>
      </span>
    );
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2", className)}>
      <Dot tone="off" />
      <span className="text-t1">Offline</span>
      {m.lastSeen && (
        <Tip label={exact(m.lastSeen)}>
          <span tabIndex={0} className="truncate tabular-nums text-t3 outline-none focus-visible:text-t1">
            last seen {agoText(m.lastSeen, now)}
          </span>
        </Tip>
      )}
    </span>
  );
}

export function DeviceIcon({ kind, className }: { kind: Machine["kind"]; className?: string }) {
  const Icon = kind === "server" ? Server : kind === "laptop" ? Laptop : kind === "phone" ? Smartphone : Monitor;
  return <Icon size={16} strokeWidth={1.5} aria-hidden className={cn("shrink-0", className)} />;
}

const kindLabel: Record<Session["kind"], string> = { t3: "T3 Code thread", hermes: "Hermes conversation", ssh: "SSH session" };

export function SessionIcon({ kind }: { kind: Session["kind"] }) {
  if (kind === "hermes")
    return (
      <span role="img" aria-label={kindLabel.hermes} className="grid size-4 place-items-center opacity-70">
        <Mark size={13} />
      </span>
    );
  const Icon = kind === "ssh" ? SquareTerminal : Code;
  return <Icon size={16} strokeWidth={1.5} role="img" aria-label={kindLabel[kind]} className="shrink-0 text-t3" />;
}

/** Tailscale IP that copies itself. */
export function CopyIp({ ip, className }: { ip: string; className?: string }) {
  const toast = useStore((s) => s.toast);
  if (!ip) return null;
  return (
    <Tip label="Copy IP">
      <button
        type="button"
        data-copy-ip={ip}
        onClick={async (e) => {
          e.stopPropagation();
          toast((await copyText(ip)) ? "Copied" : "Couldn't copy");
        }}
        className={cn(
          "-mx-1.5 inline-flex h-7 items-center rounded-md px-1.5 text-sm tabular-nums text-t2 transition-colors duration-150 hover:bg-fill hover:text-t1",
          className,
        )}
      >
        {ip}
      </button>
    </Tip>
  );
}

/** Section title inside a machine card. */
export function SectionHead({ title, count, note }: { title: string; count?: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="flex h-6 items-center gap-2 px-5">
      <h3 className="text-sm font-medium text-t1">{title}</h3>
      {count !== undefined && <span className="text-sm tabular-nums text-t3">{count}</span>}
      {note && <span className="ml-auto truncate text-xs text-t3">{note}</span>}
    </div>
  );
}

/* ---------------- Vitals ---------------- */

function Vital({
  label,
  value,
  detail,
  tip,
  testId,
}: {
  label: string;
  value: number;
  detail: string;
  tip: string;
  testId: string;
}) {
  return (
    <Tip label={tip} side="top">
      <div tabIndex={0} data-vital={testId} className="min-w-0 rounded-md outline-offset-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-1 text-sm">
          <span className="text-t2">{label}</span>
          <Ticker value={value * 100} format={(n) => `${Math.round(n)}%`} className="text-t1" />
        </div>
        <Meter value={value} tone={toneOf(value)} className="mt-2" />
        <div className="mt-2 text-xs tabular-nums text-t2">{detail}</div>
      </div>
    </Tip>
  );
}

function Fact({ label, children, tip }: { label: string; children: React.ReactNode; tip?: string }) {
  const body = (
    <div tabIndex={tip ? 0 : undefined} className="min-w-0 rounded-md outline-offset-4">
      <div className="text-xs text-t3">{label}</div>
      <div className="mt-1 truncate text-sm tabular-nums text-t1">{children}</div>
    </div>
  );
  return tip ? (
    <Tip label={tip} side="top">
      {body}
    </Tip>
  ) : (
    body
  );
}

/** CPU, memory and disk as three meters, then uptime, battery and temperature in the same columns. */
export function Vitals({ s, dim }: { s: MachineStats; dim?: boolean }) {
  const cpu = cpuOf(s);
  const mem = s.memTotal ? s.memUsed / s.memTotal : 0;
  const disk = s.diskTotal ? s.diskUsed / s.diskTotal : 0;
  const [l1, l5, l15] = s.load.map((n) => n.toFixed(2));
  return (
    <div className={cn("px-5 transition-opacity duration-300", dim && "opacity-50")}>
      <div className="grid grid-cols-3 gap-x-6 max-sm:gap-x-4">
        <Vital
          testId="cpu"
          label="CPU"
          value={cpu}
          detail={`${s.cores} cores`}
          tip={`Load ${l1} · ${l5} · ${l15} (1, 5, 15 min) on ${s.cores} cores`}
        />
        <Vital
          testId="mem"
          label="Memory"
          value={mem}
          detail={usedOf(s.memUsed, s.memTotal)}
          tip={`${(s.memUsed / 1024 ** 3).toFixed(2)} of ${(s.memTotal / 1024 ** 3).toFixed(2)} GB in use`}
        />
        <Vital
          testId="disk"
          label="Disk"
          value={disk}
          detail={usedOf(s.diskUsed, s.diskTotal)}
          tip={`${usedOf(s.diskTotal - s.diskUsed, s.diskTotal).replace(" of ", " free of ")}`}
        />
      </div>
      <div className="mt-5 grid grid-cols-3 gap-x-6 max-sm:gap-x-4">
        <Fact label="Uptime" tip={`Up since ${exact(s.reportedAt - s.uptimeSec * 1e3)}`}>
          {uptime(s.uptimeSec)}
        </Fact>
        {s.battery ? (
          <Fact label="Battery">
            {s.battery.percent}%
            <span className={cn(s.battery.percent <= 20 && !s.battery.charging ? "text-warn" : "text-t3")}>
              {" "}
              {s.battery.charging ? (s.battery.percent >= 100 ? "on power" : "charging") : "on battery"}
            </span>
          </Fact>
        ) : (
          <Fact label="Load · 1 min">{l1}</Fact>
        )}
        {s.tempC === undefined ? <Fact label="Sampled">{new Date(s.reportedAt).toLocaleTimeString([], { hour:"2-digit", minute:"2-digit", second:"2-digit" })}</Fact> : (
          <Fact label="Temperature">
            <span className={cn(s.tempC >= 90 ? "text-bad" : s.tempC >= 80 && "text-warn")}>{Math.round(s.tempC)} °C</span>
          </Fact>
        )}
      </div>
    </div>
  );
}

/* ---------------- Rows ---------------- */

const rowBase =
  "flex min-h-10 items-center gap-3 px-5 text-sm outline-offset-[-2px] transition-colors duration-150";

function RowShell({
  url,
  label,
  children,
  data,
}: {
  url?: string;
  label: string;
  children: React.ReactNode;
  data: Record<string, string>;
}) {
  if (url)
    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        aria-label={label}
        className={cn(rowBase, "group hover:bg-card-hover")}
        {...data}
      >
        {children}
        <ArrowUpRight
          size={14}
          strokeWidth={1.5}
          aria-hidden
          className="-ml-1 shrink-0 text-t4 transition-colors duration-150 group-hover:text-t2 group-focus-visible:text-t2"
        />
      </a>
    );
  return (
    <div className={rowBase} {...data}>
      {children}
      <span aria-hidden className="w-[10px] shrink-0" />
    </div>
  );
}

export function ServiceRow({ svc, frozen }: { svc: Service; frozen?: boolean }) {
  const down = svc.status === "down";
  const unknown = svc.status === "unknown" || frozen;
  return (
    <RowShell url={svc.url} label={`Open ${svc.name}`} data={{ "data-service-id": svc.id }}>
      <span className="grid w-4 shrink-0 place-items-center">
        <Dot tone={unknown ? "off" : down ? "bad" : "ok"} />
      </span>
      <span className="flex min-w-0 flex-1 items-baseline gap-2.5">
        <span className="shrink-0 text-t1">{svc.name}</span>
        {svc.detail && <span className="truncate text-t3">{svc.detail}</span>}
      </span>
      {down && !frozen ? (
        <span className="shrink-0 text-bad">Down</span>
      ) : svc.status === "unknown" && !frozen ? (
        <span className="shrink-0 text-t3">Unknown</span>
      ) : svc.latencyMs !== undefined && !frozen ? (
        <span className="shrink-0 tabular-nums text-t3">{svc.latencyMs} ms</span>
      ) : null}
    </RowShell>
  );
}

export function SessionRow({ s, now, frozen }: { s: Session; now: number; frozen?: boolean }) {
  const idle = s.status === "idle" || frozen;
  return (
    <RowShell url={s.url} label={`Open ${s.title}`} data={{ "data-session-id": s.id }}>
      <span className="grid w-4 shrink-0 place-items-center">
        <SessionIcon kind={s.kind} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col py-2">
        <span className={cn("truncate", idle ? "text-t2" : "text-t1")}>{s.title}</span>
        {s.detail && <span className="truncate text-xs text-t3">{s.detail}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-2.5">
        {!frozen && s.status === "running" && <Spinner size={11} />}
        {!frozen && s.status === "waiting" && (
          <span className="flex items-center gap-1.5 text-warn">
            <Dot tone="warn" />
            Waiting
          </span>
        )}
        <Tip label={`${s.status === "idle" ? "Last active" : "Since"} ${exact(s.since)}`}>
          <span tabIndex={-1} className="min-w-[3.25rem] text-right tabular-nums text-t3">
            {elapsed(s.since, now)}
          </span>
        </Tip>
      </span>
    </RowShell>
  );
}
