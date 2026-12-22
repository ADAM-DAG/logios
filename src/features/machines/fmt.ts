import { useEffect, useState } from "react";
import { ago } from "@/lib/format";
import type { Machine, MachineStats, Service, Session } from "@/lib/types";

const GiB = 1024 ** 3;
const D = 86_400_000;

/** Current time, refreshed so relative times keep ticking. */
export function useNow(every = 30e3) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(t);
  }, [every]);
  return now;
}

const one = (n: number) => n.toFixed(1).replace(/\.0$/, "");

/** Network traffic, decimal units like Tailscale: "13.3 MB", "820 KB". */
export function bytes(n: number) {
  if (n >= 1e12) return `${one(n / 1e12)} TB`;
  if (n >= 1e9) return `${one(n / 1e9)} GB`;
  if (n >= 1e6) return `${one(n / 1e6)} MB`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} KB`;
  return `${Math.round(n)} B`;
}

/** Memory / disk as "9.4 of 31 GB", "212 of 468 GB", "1.2 of 2 TB". */
export function usedOf(used: number, total: number) {
  const tb = total >= 1000 * GiB;
  const unit = tb ? GiB * 1024 : GiB;
  const u = used / unit;
  const t = total / unit;
  const fu = u >= 100 ? String(Math.round(u)) : one(u);
  const ft = t >= 10 ? String(Math.round(t)) : one(t);
  return `${fu} of ${ft} ${tb ? "TB" : "GB"}`;
}

/** "23d 4h", "5h 12m", "14m". */
export function uptime(sec: number) {
  const m = Math.floor(sec / 60);
  if (m < 60) return `${Math.max(1, m)}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}

/** Elapsed time since a moment: "<1m", "47m", "10h 24m", "3d 2h". */
export function elapsed(since: number, now: number) {
  const s = Math.max(0, now - since) / 1e3;
  return s < 60 ? "<1m" : uptime(s);
}

/** "just now", "12m ago", "3d ago". */
export function agoText(ms: number, now: number) {
  const a = ago(ms, now);
  return a === "now" ? "just now" : `${a} ago`;
}

/** Exact local time for tooltips: "Thu 27 Nov, 09:41". */
export function exact(ms: number) {
  return new Date(ms).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function keyExpiry(ms: number, now: number) {
  const days = Math.round((ms - now) / D);
  if (ms <= now) return { text: "Key expired", tone: "bad" as const };
  if (days < 1) return { text: "Key expires today", tone: "warn" as const };
  return { text: `Key expires in ${days} ${days === 1 ? "day" : "days"}`, tone: days <= 14 ? ("warn" as const) : undefined };
}

export const STALE_MS = 3 * 60e3;

export function toneOf(fraction: number): "default" | "warn" | "bad" {
  return fraction >= 0.92 ? "bad" : fraction >= 0.8 ? "warn" : "default";
}

export function cpuOf(s: MachineStats) {
  return s.cpuFraction ?? Math.min(1, s.load[0] / Math.max(1, s.cores));
}

/** How the board's host reaches the machine, in words. */
export function connectionText(m: Machine) {
  if (m.self) return "This machine";
  if (!m.online) return undefined;
  if (m.connection === "direct") return "Direct";
  if (m.connection === "relay") return m.relay ? `Relayed via ${m.relay}` : "Relayed";
  if (m.connection === "idle") return "Idle";
  return undefined;
}

const sessionRank = { running: 0, waiting: 1, idle: 2 } as const;
export const sortSessions = (list: Session[]) =>
  [...list].sort((a, b) => sessionRank[a.status] - sessionRank[b.status] || b.since - a.since);

const serviceRank = { down: 0, unknown: 1, up: 2 } as const;
export const sortServices = (list: Service[]) => [...list].sort((a, b) => serviceRank[a.status] - serviceRank[b.status]);

/** The tailnet domain from any MagicDNS name: "example.invalid". */
export function tailnetOf(machines: Machine[]) {
  const dns = machines.find((m) => m.dns)?.dns;
  return dns ? dns.split(".").slice(1).join(".") : undefined;
}

/**
 * Copy text. The board is often served over plain http on the tailnet, where
 * the async Clipboard API is missing, so fall back to a hidden textarea.
 */
export async function copyText(text: string) {
  try {
    if (window.isSecureContext && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  const el = document.createElement("textarea");
  el.value = text;
  el.setAttribute("readonly", "");
  el.style.position = "fixed";
  el.style.opacity = "0";
  document.body.appendChild(el);
  el.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  el.remove();
  return ok;
}
