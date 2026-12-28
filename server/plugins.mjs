import { apps, localConnection, endpoint } from "./apps.mjs";
import { cardId, provider, customId, cardName } from "./providers.mjs";
import {
  connections,
  connectionSettings,
  inspectConnection,
} from "./connections.mjs";
import { overview, handledMail } from "./overview.mjs";
import { collect } from "./mail.mjs";
import os from "node:os";
import { execFile } from "node:child_process";
import { readFileSync, statfsSync } from "node:fs";
import { home, state, read } from "./state.mjs";
import { localReport, mergeLimits } from "./telemetry.mjs";

const profiles = process.env.LOGIOS_SERVICES?.split(",") ?? [];
export const managed = {};
if (profiles.includes("hermes") || profiles.includes("ai")) {
  managed.hermes = {
    url: profiles.includes("hermes") ? "http://hermes-provider:8642" : "http://hermes:8642",
    secret: process.env.HERMES_KEY,
  };
  if (profiles.includes("ai")) managed.ollama = { url: "http://ollama:11434" };
}
if (profiles.includes("automation")) managed.n8n = { url: "http://n8n:5678" };
if (profiles.includes("voice"))
  managed.speech = {
    url: "http://speech:8000",
    secret: process.env.SPEECH_KEY,
  };
export const plugins = {
  hermes: {
    name: "Hermes",
    path: "/v1/models",
    detail: "Use your agent and its provider",
  },
  ollama: {
    name: "Ollama",
    path: "/api/tags",
    detail: "Local language models",
  },
  compatible: {
    name: "OpenAI-compatible",
    path: "/models",
    detail: "LM Studio, llama.cpp or a hosted API",
  },
  n8n: { name: "n8n", path: "/healthz", detail: "Workflow automation" },
  speech: { name: "Dictation", path: "/health", detail: "Speech to text" },
  mail: { name: "Mail", detail: "Read your inbox over IMAP" },
  ...connections,
};
export const serviceIds = () => [
  ...Object.keys(plugins),
  ...Object.keys(state.plugins).filter(customId),
];
export const config = (id) => state.plugins[id] ?? managed[id];
export function validate(id, input) {
  if (cardId(id))
    return localConnection(apps, id, connectionSettings(id, input));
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
    Buffer.byteLength(secret) > 8192 ||
    /\p{Cc}/u.test(secret) ||
    (secret && String(input.url).includes(secret)) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (id !== "compatible" &&
      url.pathname !== "/" &&
      !(id === "hermes" && /^\/p\/[a-z0-9_-]+\/?$/i.test(url.pathname)))
  )
    throw Error();
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
        (["ollama", "hermes", "compatible"].includes(id) &&
          url.hostname === "host.docker.internal"))
    )
  )
    throw Error();
  const base = url.pathname.replace(/\/+$/, "");
  return {
    url: url.origin + (base || (id === "compatible" ? "/v1" : "")),
    secret,
  };
}
export function request(id, path, init = {}, settings = config(id)) {
  const headers = { ...init.headers };
  if (settings.secret) {
    if (id === "n8n") headers["X-N8N-API-KEY"] = settings.secret;
    else if (id === "proxmox")
      headers.Authorization =
        "PVEAPIToken=" + settings.tokenId + "=" + settings.secret;
    else if (settings.auth === "api-key")
      headers["X-API-Key"] = settings.secret;
    else
      headers.Authorization =
        (id === "gitea" || settings.auth === "token" ? "token " : "Bearer ") +
        settings.secret;
  }
  return fetch(endpoint(apps, id, settings) + path, {
    ...init,
    headers,
    redirect: "error",
    signal: init.signal ?? AbortSignal.timeout(4500),
  });
}
export async function inspect(id, settings = config(id), fresh = false, inbox) {
  const { name, path, detail } = plugins[provider(id)];
  const backup =
    id === "restic" && apps.restic ? read("stack-backup", null) : null;
  const info = {
    id,
    name: customId(id) ? cardName(id, settings) : name,
    detail,
    managed: !!managed[id] && !state.plugins[id],
    status: "unknown",
    ...(Object.hasOwn(apps, id)
      ? {
          installed: {
            url: apps[id].url,
            latest:
              backup?.latest ??
              (id === "restic"
                ? read("dashboard-backup", {})?.latest
                : undefined),
            volumes: backup?.volumes,
          },
        }
      : {}),
  };
  if (id === "mail" && (!settings || settings === state.plugins.mail)) {
    const { mailboxes } = await (inbox ?? collect());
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
  if (settings.localApp && !apps[id])
    return {
      ...info,
      paused: true,
      detail: "Stopped in setup. Select the app again to resume checks.",
    };
  if (cardId(id)) {
    return {
      ...info,
      ...(settings.localApp && settings.url === apps[id]?.url
        ? { launchUrl: apps[id].url }
        : {}),
      ...(await inspectConnection(id, settings, request, fresh)),
    };
  }
  const start = Date.now();
  try {
    if (id === "mail") {
      const { inbox } = await import("./mail.mjs");
      await inbox(settings);
    } else {
      const res = await request(id, path, {}, settings);
      if (!res.ok) throw Error();
      if (["ollama", "hermes", "compatible"].includes(id)) {
        const data = await res.json();
        const names =
          id === "ollama"
            ? data.models.map((m) => m.name)
            : data.data.map((m) => m.id);
        info.models = [
          ...new Set(
            names.filter(
              (name) =>
                typeof name === "string" &&
                /^[^\s\x00-\x1f]{1,256}$/.test(name) &&
                (!settings.secret || !name.includes(settings.secret)),
            ),
          ),
        ];
        if (!info.models.length && id !== "ollama") throw Error();
        info.detail =
          id === "hermes"
            ? "Gateway reachable" +
              (info.models.length > 1
                ? " + " + (info.models.length - 1) + " routes"
                : "")
            : info.models.length > 3
              ? info.models.length + " models available"
              : info.models.join(", ") || "No models installed";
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
      } else {
        if (id === "n8n") {
          info.needsKey = true;
          info.detail = "Editor reachable · API key missing";
        }
        await res.body?.cancel();
      }
    }
    return { ...info, status: "up", latencyMs: Date.now() - start };
  } catch {
    return { ...info, status: "down" };
  }
}
export const services = (fresh = false, inbox) =>
  Promise.all(serviceIds().map((id) => inspect(id, config(id), fresh, inbox)));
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
let memUsedSample;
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
function measureMem() {
  const total = os.totalmem();
  if (process.platform === "linux") {
    try {
      const match = readFileSync("/proc/meminfo", "utf8").match(
        /^MemAvailable:\s+(\d+)\s+kB$/m,
      );
      if (match)
        memUsedSample = Math.max(0, total - Number(match[1]) * 1024);
    } catch {
      /* Fall back to os.freemem(). */
    }
    return;
  }
  if (process.platform === "darwin") {
    execFile("vm_stat", { timeout: 2000 }, (err, out) => {
      if (err || !out) return;
      const page = Number(out.match(/page size of (\d+) bytes/)?.[1]);
      if (!page) return;
      const pages = (label) =>
        Number(out.match(new RegExp(`^${label}:\\s+(\\d+)\\.`, "m"))?.[1] ?? 0);
      const avail =
        (pages("Pages free") +
          pages("Pages inactive") +
          pages("Pages speculative") +
          pages("Pages purgeable")) *
        page;
      memUsedSample = Math.max(0, Math.min(total, total - avail));
    });
  }
}
measureMem();
setTimeout(measureCpu, 250).unref();
setInterval(() => {
  measureCpu();
  measureMem();
}, 3000).unref();

function fields(row, keys) {
  return Object.fromEntries(keys.filter(k => Object.hasOwn(row, k)).map(k => [k, row[k]]));
}

export function phoneDraft(d) {
  const draft = fields(d, ["id", "conversation", "kind", "account", "to", "toName", "service",
    "cc", "bcc", "from", "mailbox", "project", "subject", "text", "base", "at", "by"]);
  if (d.attachments || d.files?.length) draft.attachments = true;
  if (d.doc || d.html || d.formatting) draft.formatting = "rich";
  return draft;
}

const summary = (row, keys) => fields(row, keys.filter(k => row[k] === null || typeof row[k] !== "object"));
const rows = (items, keys) => Array.isArray(items)
  ? items.filter(v => v && typeof v === "object").map(v => summary(v, keys)) : [];

// Keep future reporter fields and dashboard-only details out of phone refreshes.
function limitReport(snapshot) {
  const { machines, subscriptions, usage, threads, projects, handled, feed, digest } = snapshot;
  snapshot.machines = [machines[0], ...rows(machines.slice(1), [
    "id", "name", "ip", "os", "primary", "kind", "online", "lastSeen", "connection",
  ])];
  snapshot.threads = rows(threads, ["id", "title", "project", "provider", "model", "status",
    "settled", "startedAt", "updatedAt", "note", "pr", "parentId", "tokens", "machine", "url"]);
  snapshot.projects = rows(projects, ["project", "tokens", "cost"]);
  for (const key of ["startedToday", "settledTotal"]) {
    if (!Number.isSafeInteger(snapshot[key])) snapshot[key] = 0;
  }
  snapshot.usage = usage.map(({ date, threadsStarted, tokens }) => ({
    date, threadsStarted: Number.isSafeInteger(threadsStarted) ? threadsStarted : 0,
    tokens: Object.fromEntries(Object.entries(tokens ?? {}).filter(
      ([id, count]) => /^[A-Za-z][A-Za-z0-9-]{0,40}$/.test(id) && Number.isFinite(count),
    )),
  }));
  snapshot.subscriptions = subscriptions.map(sub => ({
    ...summary(sub, ["id", "provider", "name", "plan", "color", "price", "renewsAt", "paused",
      "connected", "detected", "checkedAt", "resets", "apiCost"]),
    windows: rows(sub.windows, ["id", "label", "hours", "used", "resetsAt"]),
  }));
  snapshot.handled = handled.map(({ entries, ...group }) => group);
  snapshot.feed = rows(feed, ["id", "at", "title", "text"]);
  snapshot.digest = digest && typeof digest === "object" ? {
    ...summary(digest, ["at", "headline", "rest"]),
    items: rows(digest.items, ["id", "title", "why", "kind", "due", "from", "project", "url"]),
  } : null;
}

function mailSummary(row) {
  const item = summary(row, ["id", "from", "address", "service", "subject", "receivedAt",
    "summary", "bucket", "state", "account", "mailbox", "project", "count", "bulk"]);
  if (row.tag && typeof row.tag === "object") item.tag = summary(row.tag, ["label", "tone"]);
  return item;
}

export async function snapshot(probes, inbox, compact = false) {
  const results = probes ?? (await services());
  const checks = results
    .filter((x) => !x.shortcut)
    .map(({ models, panel, incomplete, ...item }) => item);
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
  const context = compact ? undefined : overview(checks, now, {
    apps: results
      .filter((x) => x.installed && !x.launchUrl)
      .map((x) => ({ id: x.id, name: x.name, ...x.installed })),
    reports,
    panels: Object.fromEntries(
      results
        .filter((x) => x.panel && !state.hiddenCards?.includes(x.id))
        .map((x) => [
          x.id,
          {
            ...x.panel,
            checkedAt: x.checkedAt,
            name: x.name,
            shortcut: x.shortcut,
          },
        ]),
    ),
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
  if (cpuFraction === undefined) measureCpu();
  const disk = statfsSync(home);
  const stats = {
    uptimeSec: os.uptime(),
    load: os.loadavg(),
    cpuFraction,
    cores: os.availableParallelism(),
    memUsed: memUsedSample ?? os.totalmem() - os.freemem(),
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
      .map(({ mailboxes, ...service }) => compact ? fields(service, ["id", "name", "status", "latencyMs", "detail"]) : service),
  };
  const { rows: all } = await (inbox ?? collect());
  const mails = all.filter(
    (m) => !state.status[m.id] || state.status[m.id] === "open",
  );
  const needs = mails.filter((m) => m.bucket === "needs").length;
  const result = {
    generatedAt: now,
    overview: context,
    usage: [],
    ...code,
    machines: [machine, ...peers],
    subscriptions: mergeLimits(state.subscriptions, detected),
    sources,
    projects,
    mails: compact ? mails.map(mailSummary) : mails,
    drafts: compact ? Object.values(state.drafts).map(phoneDraft) : Object.values(state.drafts),
    mailCounts: { needs, fyi: mails.length - needs },
    mailTotalToday: all.filter(
      (m) => m.receivedAt >= new Date().setHours(0, 0, 0, 0),
    ).length,
    handled: handledMail(all, state.status),
    digest: state.digest ?? null,
    digestRunning: false,
    feed: state.feed ?? [],
  };
  if (compact) limitReport(result);
  return result;
}
