import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";

process.env.LOGIOS_HOME = mkdtempSync(join(tmpdir(), "logios-services-"));
const { validate, inspect, services, snapshot } = await import(
  "../server/plugins.mjs"
);
const { state, save } = await import("../server/state.mjs");
const { monitor } = await import("../server/monitor.mjs");
const { digest } = await import("../server/briefings.mjs");
const { overview } = await import("../server/overview.mjs");
const { inspectConnection } = await import("../server/connections.mjs");
const secret = randomBytes(24).toString("hex");
const url = "https://tasks.example.org";
const github = () =>
  validate("github", { repo: "example/studio", secret, url });
const tasks = () => validate("vikunja", { url, secret });

test("connections lock GitHub to its API and accept only trusted origins and entity names", () => {
  assert.equal(github().url, "https://api.github.com");
  for (const repo of [
    "../owner",
    "owner/..",
    "owner/repo/pulls",
    "name",
    "owner/repo?x=3",
    "a/b%2Fc",
    "https://example.org",
  ]) {
    assert.throws(() => validate("github", { repo }));
  }
  for (const endpoint of [
    "http://tasks.example.org",
    "ftp://127.0.0.1",
    "https://token@tasks.example.org",
    url + "/path",
    url + "?token=x",
    url + "#id",
  ]) {
    assert.throws(() => validate("vikunja", { url: endpoint, secret }));
  }
  assert.throws(() => validate("vikunja", { url }));
  for (const entities of [
    "",
    "camera",
    "light.door/other",
    "light.hall?x=1",
    Array.from({ length: 7 }, (_, i) => "light.id" + i).join(","),
  ]) {
    assert.throws(() => validate("homeassistant", { url, secret, entities }));
  }
  assert.deepEqual(
    validate("homeassistant", {
      url,
      secret,
      entities: "sensor.temp, sensor.temp\nlight.door",
    }).entities,
    ["sensor.temp", "light.door"],
  );
});

test("GitHub shares concurrent probes, isolates new credentials and constructs its own links", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (address, init) => {
    requests.push(address);
    assert.ok(init.headers.Authorization === "Bearer " + secret);
    assert.equal(init.redirect, "error");
    assert.equal(init.method ?? "GET", "GET");
    return Response.json(
      Array.from({ length: 6 }, (_, i) => ({
        number: i + 1,
        draft: i === 0,
        title: "Change " + i,
        body: secret,
        html_url: "https://bad.example",
      })),
    );
  });
  const settings = github();
  const [a, b] = await Promise.all([
    inspect("github", settings),
    inspect("github", settings),
  ]);
  assert.deepEqual(a, b);
  assert.equal(requests.length, 1);
  assert.match(
    requests[0],
    /^https:\/\/api\.github\.com\/repos\/example\/studio\/pulls\?state=open/,
  );
  assert.equal(a.panel.rows.length, 5);
  assert.equal(a.panel.rows[0].value, "Draft");
  assert.equal(
    a.panel.rows[0].href,
    "https://github.com/example/studio/pull/1",
  );
  assert(!JSON.stringify(a).includes(secret));
  await inspect("github", settings);
  assert.equal(requests.length, 1);
  await inspect("github", settings, true);
  await inspect("github", github());
  assert.equal(requests.length, 3);
});

test("bad upstream responses, rate limits and secrets produce safe errors", async () => {
  for (const result of [
    () => new Response(secret, { status: 401 }),
    () => new Response(secret, { status: 429 }),
    () => Response.json([{ number: 2, title: secret }]),
    () => Response.json([{ number: 1, title: "a".repeat(2100000) }]),
    () => Response.json([{ number: "../2", title: "Untrusted ID" }]),
    () => Response.json({ error: secret }),
    () => new Response("invalid JSON"),
    () => {
      throw Error(secret);
    },
  ]) {
    const checked = await inspectConnection("github", github(), result);
    assert.equal(checked.status, "down");
    assert(!checked.panel && !JSON.stringify(checked).includes(secret));
  }
});

test("task sorting, entity failures and failed providers stay independent on Home", async (t) => {
  const reads = [];
  t.mock.method(globalThis, "fetch", async (address) => {
    const route = new URL(address);
    reads.push(route.pathname);
    if (route.host === "api.github.com")
      return new Response(secret, { status: 503 });
    if (route.pathname === "/api/v1/tasks") {
      assert.equal(route.searchParams.get("sort_by"), "due_date");
      assert.ok(route.searchParams.get("filter").includes("done = false"));
      return Response.json([
        { id: 3, title: "Tomorrow", due_date: "2027-01-03T02:00:00Z" },
        {
          id: 2,
          title: "Complete",
          done: true,
          due_date: "2027-01-01T04:30:00Z",
        },
        { id: 4, title: "Undated", due_date: "0001-01-01T00:00:00Z" },
        {
          id: 1,
          title: "Today",
          due_date: "2027-01-02T03:00:00Z",
          description: secret,
        },
      ]);
    }
    if (route.pathname === "/api/states/sensor.temp")
      return Response.json({
        state: "17",
        entity_id: "sensor.temp",
        attributes: { unit_of_measurement: "°C", other: secret },
      });
    return new Response(null, { status: 404 });
  });
  const original = state.plugins;
  t.after(() => (state.plugins = original));
  state.plugins = {
    github: github(),
    vikunja: tasks(),
    homeassistant: validate("homeassistant", {
      url,
      secret,
      entities: "sensor.temp, light.hall",
    }),
  };
  const data = await snapshot(await services());
  const { panels } = data.overview;
  assert.equal(panels.github, undefined);
  assert.deepEqual(
    panels.vikunja.rows.map((r) => r.title),
    ["Today", "Tomorrow"],
  );
  assert.equal(panels.vikunja.rows[0].href, url + "/tasks/1");
  assert.equal(panels.homeassistant.rows[0].value, "17 °C");
  assert.equal(panels.homeassistant.rows[1].warning, true);
  assert.deepEqual(
    reads.filter((r) => r.includes("/states")),
    ["/api/states/sensor.temp", "/api/states/light.hall"],
  );
  assert(!JSON.stringify(data).includes(secret));
  assert(!JSON.stringify(data.machines).includes("Tomorrow"));
  assert.equal(
    data.overview.services.find((s) => s.id === "homeassistant").partial,
    true,
  );
  const summary = digest(data).rest;
  assert.match(summary, /Vikunja · 2 scheduled tasks/);
  assert.match(summary, /Offline: GitHub/);
  assert(!summary.includes("Tomorrow"));
  delete state.plugins.vikunja;
  assert(!(await snapshot()).overview.panels.vikunja);
});

test("cached provider readings count once in the service history", () => {
  const now = Date.now() + 1000;
  const sample = [{ id: "github", status: "up", checkedAt: now }];
  overview(sample, now, {});
  overview(sample, now + 3000, {});
  const data = overview(sample, now + 20000, {});
  assert.equal(
    data.samples.filter((x) => x.at >= now && "github" in x.up).length,
    1,
  );
});

test("outage alerts require opt-in and two failures, suppress repeats and reset on replacement", async () => {
  let enabled = false,
    source = {},
    status = "down",
    probes = 0;
  const alerts = [];
  const watcher = monitor({
    enabled: () => enabled,
    identity: () => ({ github: source }),
    probe: async () => {
      probes++;
      return [{ id: "github", name: "GitHub", status }];
    },
    notify: (msg) => alerts.push(msg),
  });
  await watcher.check();
  assert.equal(probes, 0);
  enabled = true;
  await Promise.all([watcher.check(), watcher.check()]);
  assert.equal(probes, 1);
  status = "up";
  await watcher.check();
  status = "down";
  await watcher.check();
  source = {};
  await watcher.check();
  assert.equal(alerts.length, 0);
  await watcher.check();
  await watcher.check();
  status = "up";
  await watcher.check();
  await watcher.check();
  assert.deepEqual(alerts, [
    "GitHub is unreachable.",
    "GitHub is back online.",
  ]);
});

test("diagnostics report optional outages without blocking managed startup", () => {
  const home = process.env.LOGIOS_HOME;
  const env = { PATH: process.env.PATH, LOGIOS_HOME: home };
  save("settings.json", { plugins: { github: github() }, accounts: [] });
  const run = (args, profiles = "") =>
    spawnSync(
      process.execPath,
      [
        "--import",
        "./tests/fixtures/connection-providers.mjs",
        "server/check.mjs",
        ...args,
      ],
      {
        env: { ...env, LOGIOS_SERVICES: profiles },
        encoding: "utf8",
        cwd: process.cwd(),
      },
    );
  const result = run(["--managed-only"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /GitHub down/);
  assert(!result.stdout.includes(secret));
  assert.equal(run([]).status, 1);
  assert.equal(run(["--managed-only"], "voice").status, 1);
  const hosted = run(["--managed-only"], "hermes");
  assert.equal(hosted.status, 1);
  assert.match(hosted.stdout, /Hermes down/);
  assert.doesNotMatch(hosted.stdout, /Hermes starter absent|Ollama down/);
});
