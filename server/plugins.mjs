import { overview, handledMail } from "./overview.mjs";
import { collect } from "./mail.mjs";
import os from "node:os";
import { readFileSync, statfsSync } from "node:fs";
import { home, state } from "./state.mjs";
import { localReport, mergeLimits } from "./telemetry.mjs";

const profiles = process.env.LOGIOS_SERVICES?.split(",") ?? [];
export const managed = {};
if (profiles.includes("ai")) {
  managed.hermes = {
    url: "http://hermes:8642",
    secret: process.env.HERMES_KEY,
  };
  managed.ollama = { url: "http://ollama:11434" };
}
if (profiles.includes("automation")) managed.n8n = { url: "http://n8n:5678" };
if (profiles.includes("voice"))
  managed.speech = {
    url: "http://speech:8000",
    secret: process.env.SPEECH_KEY,
  };
export const plugins = {
  hermes: { name: "Hermes", path: "/health", detail: "Agent chat and replies" },
  ollama: {
    name: "Ollama",
    path: "/api/tags",
    detail: "Local language models",
  },
  n8n: { name: "n8n", path: "/healthz", detail: "Workflow automation" },
  speech: { name: "Dictation", path: "/health", detail: "Speech to text" },
  mail: { name: "Mail", detail: "Read your inbox over IMAP" },
};
export const config = (id) => state.plugins[id] ?? managed[id];
export function validate(id, input) {
  if (!Object.hasOwn(plugins, id)) throw Error();
  const secret = String(input.secret || "");
  if (id === "mail") {
    if (
      typeof input.host !== "string" ||
      !/^[a-z0-9.-]+$/i.test(input.host) ||
      !input.user ||
      !secret
    )
      throw Error();
    return { host: input.host, user: String(input.user), secret };
  }
  const url = new URL(input.url);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw Error();
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
  )
    throw Error();
  return { url: url.origin, secret };
}
export function request(id, path, init = {}, settings = config(id)) {
  const headers = { ...init.headers };
  if (settings.secret)
    headers[id === "n8n" ? "X-N8N-API-KEY" : "Authorization"] =
      id === "n8n" ? settings.secret : "Bearer " + settings.secret;
  return fetch(settings.url + path, {
    ...init,
    headers,
    redirect: "error",
    signal: init.signal ?? AbortSignal.timeout(4500),
  });
}
export async function inspect(id, settings = config(id)) {
  const { name, path, detail } = plugins[id];
  const info = {
    id,
    name,
    detail,
    managed: !!managed[id] && !state.plugins[id],
    status: "unknown",
  };
  if (id === "mail" && (!settings || settings === state.plugins.mail)) {
    const { mailboxes } = await collect();
    const count = mailboxes.filter((m) => m.online).length;
    return {
      ...info,
      mailboxes,
      status: !mailboxes.length ? "unknown" : count ? "up" : "down",
      detail: mailboxes.length
        ? count + " of " + mailboxes.length + " inboxes online"
        : detail,
    };
  }
  if (!settings) return info;
  const start = Date.now();
  try {
    if (id === "mail") {
      const { inbox } = await import("./mail.mjs");
      await inbox(settings);
    } else {
      const res = await request(id, path, {}, settings);
      if (!res.ok) throw Error();
      if (id === "ollama") {
        const { models } = await res.json();
        info.detail =
          models.map((m) => m.name).join(", ") || "No models installed";
      } else if (id === "n8n" && settings.secret) {
        const list = await request(
          id,
          "/api/v1/workflows?limit=100",
          {},
          settings,
        );
        if (!list.ok) throw Error();
        const flows = (await list.json()).data;
        info.detail =
          flows.filter((f) => f.active).length + " active workflows";
      } else await res.body?.cancel();
    }
    return { ...info, status: "up", latencyMs: Date.now() - start };
  } catch {
    return { ...info, status: "down" };
  }
}
export const services = () =>
  Promise.all(Object.keys(plugins).map((id) => inspect(id)));
// Sample across requests. Load average also includes tasks waiting for CPU or I/O.
function cpuTimes() {
  let total = 0,
    idle = 0;
  for (const { times } of os.cpus()) {
    total += times.user + times.nice + times.sys + times.idle + times.irq;
    idle += times.idle;
  }
  return { total, idle };
}
let previous = cpuTimes();
let cpuFraction;
function measureCpu() {
  const next = cpuTimes();
  const elapsed = next.total - previous.total;
  if (elapsed > 0)
    cpuFraction = Math.max(
      0,
      Math.min(1, 1 - (next.idle - previous.idle) / elapsed),
    );
  previous = next;
}
setInterval(measureCpu, 3000).unref();

export async function snapshot() {
  const checks = await services();
  const now = Date.now();
  const sources = {};
  for (const id of ["mail", "hermes", "t3", "mac", "tailscale"]) {
    const item = checks.find((x) => x.id === id);
    sources[id] = {
      ok: item?.status !== "down",
      at: now,
      ...(item?.status === "down"
        ? { message: "Check the connection in Services" }
        : {}),
    };
  }
  const reports = !!(process.env.LOGIOS_T3_DIR || process.env.LOGIOS_T3_REPORT);
  const mail = checks.find((x) => x.id === "mail");
  if (mail.status === "unknown")
    sources.mail = { ok: false, at: now, message: "Mail is not connected" };
  if (mail.mailboxes?.some((m) => !m.online))
    sources.mail = { ok: false, at: now, message: mail.detail };
  const context = overview(checks, now, {
    reports,
    schedule: state.schedule ?? { times: [], zone: "UTC" },
    n8nPort:
      managed.n8n && config("n8n")?.url === managed.n8n.url
        ? Number(process.env.N8N_PORT || 5679)
        : undefined,
  });
  let detected = [],
    peers = [],
    projects = [];
  let code = { threads: [], startedToday: 0, settledTotal: 0 };
  if (process.env.LOGIOS_T3_DIR || process.env.LOGIOS_T3_REPORT) {
    try {
      const report = process.env.LOGIOS_T3_REPORT
        ? JSON.parse(readFileSync(process.env.LOGIOS_T3_REPORT, "utf8"))
        : localReport(process.env.LOGIOS_T3_DIR);
      detected = report.limits ?? [];
      projects = report.projects ?? [];
      peers = report.peers ?? [];
      if (report.tailnetError) sources.tailscale.ok = false;
      if (report.codeAvailable === false) sources.t3.ok = false;
      if (report.at && now - report.at > 300000)
        sources.t3 = {
          ok: false,
          at: report.at,
          message: "Report older than five minutes",
        };
      const { threads, startedToday, settledTotal, startedByDay } = report;
      code = {
        threads,
        startedToday,
        settledTotal,
        usage: Array.from({ length: 14 }, (_, index) => {
          // Group by the reporter's midnight even when Docker runs in UTC.
          const stamp =
            (report.midnight ?? new Date(now).setHours(0, 0, 0, 0)) +
            (index - 13) * 86400000;
          const byDay = (data) =>
            Object.entries(data ?? {}).find(
              ([key]) => Math.abs(Number(key) - stamp) < 43200000,
            );
          const starts = byDay(startedByDay),
            totals = byDay(report.totals);
          const date = Number(starts?.[0] ?? totals?.[0] ?? stamp);
          return {
            date: +date,
            threadsStarted: starts?.[1] ?? 0,
            tokens: totals?.[1] ?? {},
          };
        }),
      };
    } catch {
      sources.t3.ok = false;
    }
  }
  const disk = statfsSync(home);
  const stats = {
    uptimeSec: os.uptime(),
    load: os.loadavg(),
    cpuFraction,
    cores: os.availableParallelism(),
    memUsed: os.totalmem() - os.freemem(),
    memTotal: os.totalmem(),
    diskUsed: (disk.blocks - disk.bfree) * disk.bsize,
    diskTotal: disk.blocks * disk.bsize,
    reportedAt: now,
  };
  const machine = {
    id: "server",
    name: "Logios",
    self: true,
    primary: true,
    kind: "server",
    os: os.type(),
    ip: "",
    online: true,
    stats,
    services: checks
      .filter((x) => x.status !== "unknown")
      .map(({ mailboxes, ...service }) => service),
  };
  const { rows: all } = await collect();
  const mails = all.filter(
    (m) => !state.status[m.id] || state.status[m.id] === "open",
  );
  const needs = mails.filter((m) => m.bucket === "needs").length;
  return {
    generatedAt: now,
    overview: context,
    usage: [],
    ...code,
    machines: [machine, ...peers],
    subscriptions: mergeLimits(state.subscriptions, detected),
    sources,
    projects,
    mails,
    drafts: Object.values(state.drafts),
    mailCounts: { needs, fyi: mails.length - needs },
    mailTotalToday: all.filter(
      (m) => m.receivedAt >= new Date().setHours(0, 0, 0, 0),
    ).length,
    handled: handledMail(all, state.status),
    digest: state.digest ?? null,
    digestRunning: false,
    feed: state.feed ?? [],
  };
}
