import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { editTarget, cardId } from "../server/providers.mjs";
import { discoverFields } from "../server/connections.mjs";
process.env.LOGIOS_HOME = mkdtempSync(join(tmpdir(), "logios-catalog-"));
const { inspect, validate, request } = await import("../server/plugins.mjs");
const { monitor } = await import("../server/monitor.mjs");
const secret = randomBytes(32).toString("base64url");
const url = "https://tools.example.org";
const tokenId = "board@pve!readonly";
const repo = "org/project";
const custom = {
  name: "Media library",
  url,
  mode: "json",
  endpoint: url + "/stats",
  auth: "api-key",
  secret,
};
const enkrio = () => validate("enkrio", { secret: "ekc_" + secret });

test("Enkrio negotiates MCP, reads tasks once and drops private data", async (t) => {
  const methods = [];
  t.mock.method(globalThis, "fetch", async (endpoint, init) => {
    assert.match(
      endpoint,
      /^https:\/\/[a-z]+\.supabase\.co\/functions\/v1\/enkrio-mcp\/mcp-key$/,
    );
    assert(init.headers.Authorization === "Bearer ekc_" + secret);
    assert.equal(init.redirect, "error");
    assert.equal(init.method, "POST");
    assert(init.headers.Accept.includes("text/event-stream"));
    const { method, params, id } = JSON.parse(init.body);
    methods.push(method);
    const reply = (result) => Response.json({ jsonrpc: "2.0", id, result });
    if (method === "initialize")
      return reply({ protocolVersion: "2025-03-26" });
    assert.equal(init.headers["MCP-Protocol-Version"], "2025-03-26");
    if (method === "notifications/initialized") {
      assert.equal(id, undefined);
      return new Response(null, { status: 202 });
    }
    assert.deepEqual(params, {
      name: "list_tasks",
      arguments: { completed: false, limit: 100 },
    });
    const items = [
      { name: "Finished", completed: true },
      { name: "Archived", completed: false, archived: true },
      { name: "Any time", completed: false },
      {
        name: "Tomorrow",
        completed: false,
        legacy_due_at: "2035-02-02T00:00:00Z",
      },
      {
        name: "Today",
        completed: false,
        legacy_due_at: "2035-02-01T00:00:00Z",
        steps: [{ done: true, title: "private" }, { done: false }],
        description: "private",
      },
    ];
    return reply({ structuredContent: { items, next_cursor: "private" } });
  });
  const settings = enkrio();
  assert.deepEqual(editTarget("enkrio", settings), {});
  const result = await inspect("enkrio", settings);
  assert.deepEqual(methods, [
    "initialize",
    "notifications/initialized",
    "tools/call",
  ]);
  assert.deepEqual(
    result.panel.rows.map((r) => r.title),
    ["Today", "Tomorrow", "Any time"],
  );
  assert.equal(result.panel.rows[0].note, "1 of 2 steps");
  assert.equal(result.detail, "3+ open tasks");
  assert(!JSON.stringify(result).includes("private"));
  await inspect("enkrio", settings);
  assert.equal(methods.length, 3);
});

test("Enkrio rejects incorrect keys, server substitution and protocol errors", async (t) => {
  assert.throws(() => validate("enkrio", { secret }));
  assert.throws(() => validate("enkrio", { secret: "ekc_" + secret, url }));
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ jsonrpc: "2.0", id: 1, error: { message: secret } }),
  );
  const result = await inspect("enkrio", enkrio());
  assert.equal(result.status, "down");
  assert(!result.detail.includes(secret));
});

test("Gitea uses the configured installation path, token and trusted pull links", async (t) => {
  t.mock.method(globalThis, "fetch", async (path, init) => {
    assert(init.headers.Authorization === "token " + secret);
    assert.equal(
      path,
      url +
        "/git/api/v1/repos/org/project/pulls?state=open&sort=recentupdate&limit=6",
    );
    return Response.json([
      { number: 42, title: "New view", html_url: "https://ignore.example" },
    ]);
  });
  const result = await inspect(
    "gitea",
    validate("gitea", { url: url + "/git/", repo, secret }),
  );
  assert.equal(result.panel.rows[0].href, url + "/git/org/project/pulls/42");
  for (const name of ["bad", "a/..", "a/b?key", "../org"])
    assert.throws(() => validate("gitea", { url, repo: name }));
});

test("Kuma uses the latest heartbeat and puts affected monitors first", async (t) => {
  t.mock.method(globalThis, "fetch", async (path, init) => {
    assert(!init.headers.Authorization);
    if (path === url + "/k/api/status-page/home")
      return Response.json({
        publicGroupList: [
          {
            monitorList: [
              { id: 1, name: "A" },
              { id: 2, name: "B" },
            ],
          },
          {
            monitorList: [
              { id: 3, name: "C" },
              { id: 4, name: "D" },
            ],
          },
        ],
      });
    assert.equal(path, url + "/k/api/status-page/heartbeat/home");
    return Response.json({
      heartbeatList: {
        1: [{ status: 0 }, { status: 1 }],
        2: [{ status: 3 }],
        3: [{ status: 0 }],
      },
      uptimeList: { "3_24": 0 },
    });
  });
  const input = { url: url + "/k/status/home" };
  const settings = validate("kuma", input);
  assert.deepEqual(editTarget("kuma", settings), input);
  const result = await inspect("kuma", settings);
  assert(result.partial);
  assert.deepEqual(
    result.panel.rows.map((r) => r.value),
    ["Down", "Unknown", "Up", "Maintenance"],
  );
  assert.equal(result.panel.rows[0].note, "0.00% · 24h");
  assert.throws(() => validate("kuma", { url, secret }));
});

test("Proxmox uses token auth and only summarizes authorized guest and node counts", async (t) => {
  t.mock.method(globalThis, "fetch", async (path, init) => {
    assert.equal(path, url + "/api2/json/cluster/resources");
    assert(
      init.headers.Authorization === "PVEAPIToken=" + tokenId + "=" + secret,
    );
    return Response.json({
      data: [
        { type: "node", status: "offline", name: "private" },
        { type: "qemu", status: "running" },
        { type: "qemu", status: "stopped" },
        { type: "storage", status: "available" },
      ],
    });
  });
  const settings = validate("proxmox", { url, tokenId, secret });
  assert.deepEqual(editTarget("proxmox", settings), { url, tokenId });
  const result = await inspect("proxmox", settings);
  assert(result.partial);
  assert.deepEqual(
    result.panel.rows.map((r) => r.value),
    ["0 / 1 online", "1 / 2 running"],
  );
  assert(!JSON.stringify(result).includes("private"));
  assert.throws(() => validate("proxmox", { url, tokenId: "root", secret }));
});

test("Restic warns once per late period, then announces a current snapshot", async () => {
  for (const hours of [0, 9000, 1.2])
    assert.throws(() => validate("restic", { hours }));
  assert.throws(() => validate("restic", { hours: 8, secret }));
  assert.throws(() => validate("restic", { latest: Date.now() + 999999 }));
  let result = await inspect(
    "restic",
    validate("restic", { hours: 2, latest: Date.now() - 3 * 3600000 }),
  );
  assert(result.partial);
  const events = [];
  const watcher = monitor({
    enabled: () => true,
    probe: async () => [result],
    identity: () => ({ restic: 2 }),
    notify: (msg) => events.push(msg),
  });
  await watcher.check();
  await watcher.check();
  await watcher.check();
  result = await inspect(
    "restic",
    validate("restic", { hours: 2, latest: Date.now() }),
  );
  await watcher.check();
  assert.deepEqual(events, [
    "Restic backup overdue.",
    "Restic backup is current again.",
  ]);
});

test("Custom JSON discovers field names without echoing values, then reads only chosen paths", async (t) => {
  t.mock.method(globalThis, "fetch", async (path, init) => {
    assert.equal(path, url + "/stats");
    assert.equal(init.redirect, "error");
    assert(init.headers["X-API-Key"] === secret);
    return Response.json({
      status: { count: 0, waiting: false },
      jobs: [{ name: "Example" }],
      token: "secret",
      echo: secret,
      other: null,
    });
  });
  assert.deepEqual(await discoverFields(custom, request), [
    "status.count",
    "status.waiting",
    "jobs.0.name",
  ]);
  const read = (fields) =>
    inspect("custom-a", validate("custom-a", { ...custom, fields }));
  const result = await read(
    "Queue = status.count\nPaused = status.waiting\nJob = jobs.0.name",
  );
  assert.deepEqual(
    result.panel.rows.map((r) => r.value),
    ["0", "false", "Example"],
  );
  for (const path of ["echo", "jobs", "other", "status.bad", "toString"]) {
    const failure = await read("Item = " + path);
    assert.equal(failure.status, "down");
    assert(!JSON.stringify(failure).includes(secret));
  }
});

test("Custom services separate shortcuts, health checks and JSON access", async (t) => {
  let hits = 0;
  t.mock.method(globalThis, "fetch", async () => {
    hits++;
    return new Response(null, { status: 204 });
  });
  const link = { name: "Lab", url };
  assert.equal(
    (await inspect("custom-a", validate("custom-a", link))).shortcut,
    true,
  );
  assert.equal(hits, 0);
  assert.equal(
    (
      await inspect(
        "custom-a",
        validate("custom-a", { ...link, mode: "health" }),
      )
    ).status,
    "up",
  );
  assert.equal(hits, 1);
  assert(!cardId("custom-../lab") && !cardId("constructor"));
  for (const change of [
    { url: "http://example.org" },
    { url: url + "?q=token" },
    { url: "https://u@a.example.org" },
    { secret },
    { mode: "health", endpoint: "https://else.example.org" },
    { mode: "json", fields: "A = a\n".repeat(7) },
    { mode: "json", fields: "X = $.a()" },
    { mode: "health", auth: "bearer" },
  ])
    assert.throws(() => validate("custom-a", { ...link, ...change }));
});

test("The preview CLI verifies the board before sending any credential or session", async () => {
  const { createServer } = await import("node:http");
  const { spawn } = await import("node:child_process");
  const { once } = await import("node:events");
  const { save } = await import("../server/state.mjs");
  save("owner", randomBytes(32).toString("hex"));
  let requests = [];
  const wrongServer = createServer((req, res) => {
    requests.push({
      get: req.method === "GET",
      cookie: !!req.headers.cookie,
      challenge: req.url.startsWith("/api/health?challenge="),
    });
    res.end(JSON.stringify({ ok: true }));
  }).listen(0, "127.0.0.1");
  await once(wrongServer, "listening");
  try {
    const child = spawn(
      process.execPath,
      ["server/service-client.mjs", "save", "enkrio"],
      { env: { ...process.env, PORT: String(wrongServer.address().port) } },
    );
    let stdout = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stdin.end(JSON.stringify({ secret }));
    const [exit] = await once(child, "exit");
    assert.equal(exit, 1);
    assert(!stdout.includes(secret));
    assert.deepEqual(requests, [{ get: true, cookie: false, challenge: true }]);
  } finally {
    wrongServer.close();
  }
});
