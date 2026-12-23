import catalog from "./catalog.json" with { type: "json" };
import { apps } from "./apps.mjs";
export { catalog };
export class ConnectionError extends Error {}
export const customId = (id) => /^custom-[a-z0-9][a-z0-9-]{0,47}$/.test(id);
export const provider = (id) => (customId(id) ? "custom" : id);
export const cardId = (id) => Object.hasOwn(catalog, provider(id));
export const cardName = (id, config) =>
  customId(id) ? config?.name : catalog[id]?.name;

const fail = (message) => {
  throw new ConnectionError(message);
};
const enkrioURL =
  "https://yhprjmcmrsvlptxevhxr.supabase.co/functions/v1/enkrio-mcp/mcp-key";

function address(raw, id) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    fail("Enter a full HTTPS URL.");
  }
  const local =
    ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) ||
    (apps[id]?.url === u.origin &&
      (id === "kuma"
        ? /^\/status\/[\w-]+\/?$/.test(u.pathname)
        : u.pathname === "/"));
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.href.length > 2048 ||
    (u.protocol !== "https:" && !(local && u.protocol === "http:"))
  )
    fail(
      "Use HTTPS without embedded credentials, query parameters or fragments.",
    );
  return u;
}

export function settingsFor(id, input) {
  const type = provider(id);
  const fields = catalog[type].fields;
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.values(input).some(
      (value) => !["string", "number"].includes(typeof value),
    ) ||
    Object.keys(input).some(
      (k) =>
        !(type === "github" && k === "url") &&
        !(type === "restic" && k === "latest") &&
        !fields.some((f) => f.key === k),
    )
  )
    fail("Unexpected field. Check the service settings.");
  const secret = input.secret ?? "";
  if (typeof secret !== "string" || secret.length > 4096 || /\s/.test(secret))
    fail("Enter a valid access token.");
  if (
    secret &&
    Object.entries(input).some(
      ([k, v]) => k !== "secret" && typeof v === "string" && v.includes(secret),
    )
  )
    fail("Put the access token only in the credential field.");
  if (type === "enkrio") {
    if (!/^ekc_[A-Za-z0-9_-]{43}$/.test(secret))
      fail("Paste the connector key from Enkrio’s AI connections.");
    return { url: enkrioURL, secret };
  }
  if (type === "restic") {
    const hours = Number(input.hours === "" ? 36 : (input.hours ?? 36));
    if (!Number.isInteger(hours) || hours < 1 || hours > 8760)
      fail("Choose between 1 and 8760 hours.");
    const latest = Number(input.latest);
    if (
      input.latest != null &&
      (!Number.isSafeInteger(latest) ||
        latest <= 0 ||
        latest > Date.now() + 300000)
    )
      fail("Choose a valid snapshot time.");
    return latest ? { hours, latest } : { hours };
  }
  if (type === "github" || type === "gitea") {
    const repo = String(input.repo ?? "").trim();
    if (
      !/^[a-z0-9_.-]{1,100}\/[a-z0-9_.-]{1,100}$/i.test(repo) ||
      repo.split("/").some((part) => /^\.{1,2}$/.test(part))
    )
      fail("Use the repository name in owner/repository format.");
    if (type === "github")
      return { url: "https://api.github.com", repo, secret };
    return {
      url: address(input.url, id).href.replace(/\/+$/, ""),
      repo,
      secret,
    };
  }
  const u = address(input.url, id);
  if (type === "custom") {
    const name = String(input.name ?? "").trim();
    if (!name || name.length > 60 || /[\x00-\x1f\x7f]/.test(name))
      fail("Enter a short, single-line name.");
    const mode = input.mode ?? "link";
    if (!["link", "json", "health"].includes(mode))
      fail("Choose a connection type.");
    const base = { name, url: u.href, mode };
    if (mode === "link") {
      if (secret || input.endpoint || input.fields || input.auth)
        fail("Shortcuts only need a name and URL.");
      return base;
    }
    const endpoint = address(input.endpoint || input.url);
    if (u.origin !== endpoint.origin)
      fail("The check URL must have the same origin as the service.");
    const auth = input.auth || "none";
    if (
      !["none", "bearer", "api-key", "token"].includes(auth) ||
      (auth === "none") !== !secret
    )
      fail("Match the authentication type and credential.");
    const result = { ...base, auth, secret, endpoint: endpoint.href };
    if (mode === "json") {
      const lines = String(input.fields ?? "")
        .trim()
        .split(/\r?\n/);
      if (
        lines.length > 6 ||
        !lines.every(
          (line) =>
            /^[^=\x00-\x1f]{1,48}=\s*[\w-]+(?:\.[\w-]+){0,7}\s*$/.test(line) &&
            line.length <= 220 &&
            line.split("=")[0].trim(),
        )
      )
        fail("Enter up to six lines like Running = stats.running.");
      result.fields = lines.join("\n");
    }
    return result;
  }
  if (type === "kuma") {
    const match = u.pathname.match(/^(.*)\/status\/([\w-]+)\/?$/);
    if (!match) fail("Use the status page URL ending in /status/your-page.");
    return { url: u.origin + match[1], slug: match[2] };
  }
  if (u.pathname !== "/") fail("Use the server root without an API path.");
  if (!secret) fail("Enter an access token.");
  if (type === "proxmox") {
    const tokenId = String(input.tokenId ?? "").trim();
    if (!/^[a-z0-9_.-]+@[a-z0-9_.-]+![a-z0-9_.-]+$/i.test(tokenId))
      fail("Enter the token ID in user@realm!name format.");
    return { url: u.origin, secret, tokenId };
  }
  if (type === "homeassistant") {
    const entities = [
      ...new Set(
        String(input.entities ?? "")
          .trim()
          .split(/[\s,]+/),
      ),
    ];
    if (
      entities.length > 6 ||
      !entities.every((x) => /^[a-z0-9_]{1,64}\.[a-z0-9_]{1,160}$/.test(x))
    )
      fail("Enter one to six entity IDs, such as sensor.office_temperature.");
    return { url: u.origin, secret, entities };
  }
  return { url: u.origin, secret };
}

// Only names and editable non-secret fields are returned to the owner UI.
export function editTarget(id, settings) {
  if (!settings) return {};
  const type = provider(id);
  const target = {};
  for (const field of catalog[type].fields) {
    if (field.type === "password") continue;
    const value = settings[field.key];
    if (value != null)
      target[field.key] = Array.isArray(value) ? value.join(", ") : value;
  }
  if (type === "kuma") target.url = settings.url + "/status/" + settings.slug;
  return target;
}

async function enkrio(call, clean) {
  // Enkrio's connector-key transport is stateless and replies with JSON.
  let version = "2025-06-18";
  async function rpc(method, params, id) {
    const res = await call(
      "",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...(method === "initialize"
            ? {}
            : { "MCP-Protocol-Version": version }),
        },
        body: JSON.stringify({ jsonrpc: "2.0", method, params, id }),
      },
      id == null ? "empty" : "json",
    );
    if (id == null) return;
    if (
      res?.jsonrpc !== "2.0" ||
      res.id !== id ||
      res.error ||
      !res.result ||
      res.result.isError
    )
      fail("Check your Enkrio connection and Tasks read permission.");
    return res.result;
  }
  const init = await rpc(
    "initialize",
    {
      protocolVersion: version,
      capabilities: {},
      clientInfo: { name: "Logios", version: "0.1.0" },
    },
    1,
  );
  if (
    !["2025-03-26", "2025-06-18", "2025-11-25"].includes(init.protocolVersion)
  )
    fail("Unsupported Enkrio MCP version.");
  version = init.protocolVersion;
  await rpc("notifications/initialized", {});
  const result = await rpc(
    "tools/call",
    { name: "list_tasks", arguments: { completed: false, limit: 100 } },
    2,
  );
  const data =
    result.structuredContent ??
    JSON.parse(result.content?.find((c) => c.type === "text")?.text);
  if (!Array.isArray(data?.items))
    fail("Enkrio returned an unexpected task list.");
  const tasks = data.items.filter((t) => t.completed === false && !t.archived);
  const due = (t) => Date.parse(t.legacy_due_at) || Infinity;
  tasks.sort(
    (a, b) =>
      due(a) - due(b) ||
      Date.parse(b.last_modified) - Date.parse(a.last_modified),
  );
  const rows = tasks.slice(0, 5).map((t) => ({
    title: clean(t.name),
    due: Number.isFinite(due(t)) ? due(t) : undefined,
    note:
      Array.isArray(t.steps) && t.steps.length
        ? t.steps.filter((x) => x.done).length +
          " of " +
          t.steps.length +
          " steps"
        : undefined,
  }));
  return {
    detail:
      tasks.length +
      (data.next_cursor ? "+" : "") +
      " open task" +
      (tasks.length === 1 ? "" : "s"),
    panel: { rows },
  };
}

export async function extraPanel(id, s, call, clean) {
  const type = provider(id);
  if (type === "enkrio") return enkrio(call, clean);
  if (type === "gitea") {
    const data = await call(
      "/api/v1/repos/" + s.repo + "/pulls?state=open&sort=recentupdate&limit=6",
    );
    if (!Array.isArray(data)) throw Error();
    const href = s.url + "/" + s.repo + "/pulls";
    const rows = data.slice(0, 5).map((item) => {
      if (!Number.isSafeInteger(item.number) || item.number < 1) throw Error();
      return {
        title: clean(item.title),
        note: s.repo + " #" + item.number,
        value: item.draft ? "Draft" : "Open",
        href: href + "/" + item.number,
      };
    });
    return {
      detail:
        rows.length +
        (data.length > 5 ? "+" : "") +
        " open pull request" +
        (rows.length === 1 ? "" : "s"),
      panel: { href, rows },
    };
  }
  if (type === "proxmox") {
    const { data } = await call("/api2/json/cluster/resources");
    if (!Array.isArray(data)) throw Error();
    const rows = [];
    for (const [type, label] of [
      ["node", "Nodes"],
      ["qemu", "Virtual machines"],
      ["lxc", "Containers"],
    ]) {
      const group = data.filter((x) => x.type === type);
      if (!group.length) continue;
      const total = group.filter(
        (x) => x.status === (type === "node" ? "online" : "running"),
      ).length;
      rows.push({
        title: label,
        value:
          total +
          " / " +
          group.length +
          (type === "node" ? " online" : " running"),
        warning: type === "node" && total !== group.length,
      });
    }
    if (!rows.length)
      fail("No resources visible. Check the user and token audit permissions.");
    return {
      partial: rows.some((r) => r.warning),
      detail: rows[0].title + " · " + rows[0].value,
      panel: { href: s.url, rows },
    };
  }
  if (type === "kuma") {
    const [{ publicGroupList }, { heartbeatList, uptimeList }] =
      await Promise.all([
        call("/api/status-page/" + s.slug),
        call("/api/status-page/heartbeat/" + s.slug),
      ]);
    const monitors = publicGroupList.flatMap((group) => group.monitorList);
    const all = monitors.map((m) => {
      const status = heartbeatList[m.id]?.at(-1)?.status;
      const rate = uptimeList?.[m.id + "_24"];
      return {
        title: clean(m.name),
        value: ["Down", "Up", "Pending", "Maintenance"][status] ?? "Unknown",
        warning: status !== 1 && status !== 3,
        note:
          typeof rate === "number"
            ? (100 * rate).toFixed(2) + "% · 24h"
            : undefined,
      };
    });
    const up = all.filter((x) => x.value === "Up").length;
    return {
      partial: all.some((r) => r.warning),
      detail: up + " of " + all.length + " monitors up",
      panel: {
        href: s.url + "/status/" + s.slug,
        rows: all
          .sort((a, b) => Number(b.warning) - Number(a.warning))
          .slice(0, 6),
      },
    };
  }
  if (type === "restic") {
    const late = !s.latest || Date.now() - s.latest > s.hours * 3600000;
    const value = !s.latest
      ? "Waiting for report"
      : late
        ? "Overdue"
        : "On time";
    return {
      partial: late,
      detail: value + " · " + s.hours + "h limit",
      panel: {
        rows: [
          { title: "Latest snapshot", at: s.latest, value, warning: late },
        ],
      },
    };
  }
  if (type === "custom") {
    let rows = [];
    if (s.mode === "json") {
      const data = await call("");
      rows = s.fields.split("\n").map((line) => {
        const [title, path] = line.split("=").map((v) => v.trim());
        let value = data;
        for (const k of path.split(".")) {
          if (!value || typeof value !== "object" || !Object.hasOwn(value, k))
            fail("A JSON field was missing. Check the paths.");
          value = value[k];
        }
        if (!["number", "boolean", "string"].includes(typeof value))
          fail("Choose a text, number or boolean value.");
        return { title, value: clean(String(value)) };
      });
    } else if (s.mode === "health") {
      await call("", {}, "empty");
      rows = [{ title: "HTTP check", value: "Online" }];
    } else rows = [{ title: "Open service", href: s.url, value: "↗" }];
    return {
      shortcut: s.mode === "link",
      detail:
        s.mode === "link"
          ? "Shortcut"
          : s.mode === "health"
            ? "Healthy"
            : rows.length +
              (rows.length === 1 ? " live value" : " live values"),
      panel: { href: s.url, rows },
    };
  }
  throw Error();
}
