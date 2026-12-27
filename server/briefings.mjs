import { randomUUID } from "node:crypto";
import { state, persist, read } from "./state.mjs";
import { snapshot, request, config } from "./plugins.mjs";
import { broadcast, appleReady, hasAlerts } from "./push.mjs";

export function preferences() {
  return {
    schedule: state.schedule ?? { times: [], zone: "UTC" },
    push: appleReady(),
    serviceAlerts: !!state.serviceAlerts,
    devices: state.devices.length,
    widgets: state.widgetDevices?.length ?? 0,
    reports: !!(process.env.LOGIOS_T3_DIR || process.env.LOGIOS_T3_REPORT),
    trusted: read("trusted", null),
    origin: process.env.LOGIOS_ORIGIN || null,
    n8nPort: Number(process.env.N8N_PORT || 5679),
  };
}
function localTime(zone, now) {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return {
    day: [values.year, values.month, values.day].join("-"),
    time: values.hour + ":" + values.minute,
  };
}
export function due(schedule, now) {
  if (!schedule?.times.length) return;
  const { day, time } = localTime(schedule.zone, now);
  const stamp = day + "T" + time;
  if (schedule.times.includes(time) && schedule.last !== stamp) return stamp;
}
export function digest(data, now = Date.now()) {
  const items = data.mails
    .filter((m) => m.bucket === "needs")
    .slice(0, 8)
    .map((m) => ({
      id: m.id,
      from: m.from,
      title: m.subject,
      why: m.summary,
      kind: "other",
      project: m.project,
    }));
  const waiting = data.threads.filter((t) => t.status === "waiting").length;
  const unavailable = data.machines[0].services
    .filter((s) => s.status === "down")
    .map((s) => s.name);
  const rest = [
    waiting
      ? waiting +
        (waiting === 1 ? " coding thread waiting" : " coding threads waiting")
      : null,
    data.overview?.services.find((s) => s.id === "mail" && s.partial)?.detail,
    ...(data.overview?.services ?? [])
      .filter(
        (s) =>
          s.status === "up" &&
          [
            "enkrio",
            "github",
            "gitea",
            "vikunja",
            "homeassistant",
            "restic",
            "kuma",
            "proxmox",
          ].includes(s.id),
      )
      .map((s) => s.name + " · " + s.detail),
    unavailable.length ? "Offline: " + unavailable.join(", ") : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    at: now,
    headline: items.length
      ? "Unread mail"
      : data.sources.mail.ok
        ? "No unread mail"
        : data.sources.mail.message || "Mail unavailable",
    items,
    rest,
  };
}
async function tick() {
  const schedule = state.schedule;
  const stamp = due(schedule, Date.now());
  if (!stamp) return;
  const data = await snapshot();
  if (schedule !== state.schedule || schedule.last === stamp) return;
  const result = digest(data);
  schedule.last = stamp;
  state.digest = result;
  const text = [
    result.headline,
    ...result.items.map((m) => "- " + m.title),
    result.rest,
  ]
    .filter(Boolean)
    .join("\n");
  state.feed = [
    ...(state.feed ?? []),
    {
      id: randomUUID(),
      title: "Briefing · " + stamp.slice(-5),
      source: "cron",
      at: Date.now(),
      text,
    },
  ].slice(-30);
  persist();
  await broadcast("Your briefing is ready.");
}
async function workflowAlerts() {
  const upstream = config("n8n");
  if (!upstream?.secret || !hasAlerts()) return;
  const response = await request(
    "n8n",
    "/api/v1/executions?status=error&limit=1",
  );
  if (!response.ok) return;
  const id = (await response.json()).data?.[0]?.id ?? "";
  if (id === state.lastFailedExecution) return;
  const alert = state.lastFailedExecution != null && id;
  state.lastFailedExecution = id;
  persist();
  if (alert) await broadcast("An n8n workflow failed.");
}
export function attachBriefings(app) {
  app.put("/api/schedule", async (c) => {
    const { times, zone } = await c.req.json();
    if (
      typeof zone !== "string" ||
      !Array.isArray(times) ||
      times.length > 8 ||
      times.some(
        (t) => typeof t !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(t),
      )
    )
      return c.json({ error: "Use up to eight 24-hour times." }, 400);
    localTime(zone, Date.now());
    state.schedule = {
      zone,
      times: [...new Set(times)].sort(),
      last: state.schedule?.last,
    };
    persist();
    return c.json({ ok: true });
  });
  app.post("/api/digest", async (c) => {
    state.digest = digest(await snapshot());
    persist();
    return c.json(state.digest);
  });
  setInterval(() => tick().catch(() => {}), 15000).unref();
  setInterval(() => workflowAlerts().catch(() => {}), 120000).unref();
}
