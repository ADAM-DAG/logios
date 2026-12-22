import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { readThreads } from "./t3.mjs";

const providers = {
  codex: ["chatgpt", "ChatGPT", "#27a880"],
  claudeAgent: ["claude", "Claude", "#e76624"],
  antigravity: ["gemini", "Gemini", "#338ced"],
  cursor: ["cursor", "Cursor", "#a4a4a4"],
};
function limits(root) {
  const found = [];
  for (const [file, [provider, name, color]] of Object.entries(providers)) {
    try {
      const data = JSON.parse(
        readFileSync(join(root, "caches", file + ".json"), "utf8"),
      );
      if (!data.enabled || data.auth?.status !== "authenticated") continue;
      const limits = data.usageLimits;
      const windows = (limits?.windows ?? [])
        .filter((w) => Number.isFinite(w.usedPercent))
        .map((w) => ({
          id: String(w.id),
          label: String(w.label ?? w.kind ?? w.id),
          hours: (w.windowDurationMins || 0) / 60,
          used: Math.min(1, Math.max(0, w.usedPercent / 100)),
          resetsAt: Date.parse(w.resetsAt) || 0,
        }));
      const plan =
        String(data.auth?.label ?? "").match(
          /\b(plus|pro|max(?: 5x| 20x)?|ultra|team|business|enterprise|free)\b/i,
        )?.[0] ?? "Connected";
      const checkedAt = Date.parse(limits?.checkedAt ?? data.checkedAt) || 0;
      found.push({
        id: "report-" + provider,
        provider,
        name,
        color,
        plan,
        checkedAt,
        windows,
        detected: true,
        connected: windows.length > 0 && Date.now() - checkedAt < 86400000,
        resets: Number(limits?.resetCredits?.availableCount) || 0,
      });
    } catch {
      /* A provider can be absent or updating its cache. */
    }
  }
  return found;
}

let last;
function usage(root, projects) {
  const dir = join(root, "userdata");
  const file = readdirSync(dir)
    .filter((f) => /^usage-scan-cache-v\d+\.json$/.test(f))
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0];
  if (!file) return {};
  const path = join(dir, file);
  const mtime = statSync(path).mtimeMs;
  if (last?.path === path && last.mtime === mtime) return last.value;
  const data = JSON.parse(readFileSync(path, "utf8"));
  const seen = new Map(),
    totals = {},
    byProject = new Map();
  const roots = projects
    .filter((p) => p.root)
    .map((p) => [p.root.replace(/[^a-zA-Z0-9]/g, "-"), p.title])
    .sort((a, b) => b[0].length - a[0].length);
  for (const [path, file] of Object.entries(data.files ?? {})) {
    if (!Array.isArray(file.r)) continue;
    const provider = file.p === "codex" ? "chatgpt" : file.p;
    if (
      !/^[a-z][a-z0-9-]{0,40}$/i.test(provider) ||
      Object.hasOwn(Object.prototype, provider)
    )
      continue;
    const folder = path.match(/\.claude\/projects\/([^/]+)\//)?.[1];
    const project =
      roots.find(([prefix]) => folder?.startsWith(prefix))?.[1] || "Other";
    for (const row of file.r) {
      if (!(row[0] > Date.now() - 15 * 86400000)) continue;
      const tokens = [3, 5, 6].reduce((n, i) => n + (Number(row[i]) || 0), 0);
      const key = row[8] == null ? Symbol() : provider + ":" + row[8];
      if (!seen.has(key) || seen.get(key).tokens > tokens)
        seen.set(key, { provider, project, tokens, at: row[0] });
    }
  }
  for (const { provider, project, tokens, at } of seen.values()) {
    const day = new Date(at).setHours(0, 0, 0, 0);
    const group = (totals[day] ??= {});
    group[provider] = (group[provider] || 0) + tokens;
    byProject.set(project, (byProject.get(project) || 0) + tokens);
  }
  const value = {
    totals,
    projects: [...byProject]
      .map(([project, tokens]) => ({ project, tokens }))
      .sort((a, b) => b.tokens - a.tokens),
  };
  last = { path, mtime, value };
  return value;
}
export function localReport(root) {
  let threads = [],
    startedToday = 0,
    settledTotal = 0,
    startedByDay = {},
    projects = [],
    metrics = {};
  let codeAvailable = false;
  try {
    ({ threads, startedToday, settledTotal, startedByDay, projects } =
      readThreads(root, "server"));
    codeAvailable = true;
  } catch {}
  try {
    metrics = usage(root, projects);
  } catch {}
  return {
    midnight: new Date().setHours(0, 0, 0, 0),
    at: Date.now(),
    threads,
    startedToday,
    settledTotal,
    startedByDay,
    codeAvailable,
    limits: limits(root),
    ...metrics,
  };
}
export function peers() {
  const data = JSON.parse(
    execFileSync("tailscale", ["status", "--json"], {
      timeout: 5000,
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );
  return Object.values(data.Peer ?? {}).map((p) => ({
    id: String(p.ID),
    name: p.HostName || "Device",
    ip: p.TailscaleIPs?.[0] || "",
    os: p.OS || "Unknown",
    primary: false,
    kind: /android|ios/i.test(p.OS) ? "phone" : "other",
    online: !!p.Online,
    lastSeen: Date.parse(p.LastSeen) || undefined,
    connection: p.CurAddr ? "direct" : p.Relay ? "relay" : "idle",
  }));
}
export function mergeLimits(local, detected) {
  const combined = local.filter((s) => !s.detected);
  for (const item of detected ?? []) {
    const index = combined.findIndex((s) => s.provider === item.provider);
    if (index < 0) combined.push(item);
    else
      combined[index] = {
        ...combined[index],
        checkedAt: item.checkedAt,
        connected: item.connected,
        windows: item.windows,
        resets: item.resets,
      };
  }
  return combined;
}
