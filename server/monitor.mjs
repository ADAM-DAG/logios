import { config, services, serviceIds } from "./plugins.mjs";
import { hasAlerts, broadcast } from "./push.mjs";
import { state, persist } from "./state.mjs";

// Count scheduled probes only. Reloading a browser never advances a failure.
export function monitor({ enabled, probe, identity, notify }) {
  const history = new Map();
  let pending = false;
  async function check() {
    if (pending) return;
    if (!enabled()) {
      history.clear();
      return;
    }
    pending = true;
    try {
      const before = identity();
      const results = await probe();
      if (!enabled()) return;
      const after = identity();
      const down = [],
        recovered = [];
      for (const id of history.keys()) if (!after[id]) history.delete(id);
      for (const { id, name, status, partial } of results) {
        const label = id.startsWith("custom-") ? "A custom service" : name;
        const source = before[id];
        if (!source || source !== after[id] || status === "unknown") {
          history.delete(id);
          continue;
        }
        const previous = history.get(id);
        const failures = previous?.source === source ? previous.failures : 0;
        if (status === "down" || (id === "restic" && partial)) {
          if (failures === 1) down.push(label);
          history.set(id, { source, failures: failures + 1 });
        } else {
          if (failures >= 2) recovered.push(label);
          history.delete(id);
        }
      }
      const changes = [];
      if (down.length)
        changes.push(
          down.length === 1
            ? down[0] === "Restic"
              ? "Restic backup overdue."
              : down[0] + " is unreachable."
            : down.length +
                (down.includes("Restic")
                  ? " services need attention."
                  : " services are unreachable."),
        );
      if (recovered.length)
        changes.push(
          recovered.length === 1
            ? recovered[0] === "Restic"
              ? "Restic backup is current again."
              : recovered[0] + " is back online."
            : recovered.length + " services are back online.",
        );
      if (changes.length) await notify(changes.join(" "));
    } finally {
      pending = false;
    }
  }
  return { check, reset: () => history.clear() };
}

export function attachMonitor(app) {
  const watcher = monitor({
    enabled: () => state.serviceAlerts === true && hasAlerts(),
    probe: () => services(true),
    identity: () =>
      Object.fromEntries(
        serviceIds().map((id) => [
          id,
          id === "mail"
            ? (state.accounts ?? config(id))
            : id === "restic"
              ? config(id)?.hours
              : config(id),
        ]),
      ),
    notify: broadcast,
  });
  app.put("/api/service-alerts", async (c) => {
    const { enabled } = await c.req.json();
    if (typeof enabled !== "boolean")
      return c.json({ error: "Choose on or off." }, 400);
    if (enabled !== !!state.serviceAlerts) watcher.reset();
    state.serviceAlerts = enabled;
    persist();
    return c.json({ enabled });
  });
  setInterval(() => watcher.check().catch(() => {}), 120000).unref();
}
