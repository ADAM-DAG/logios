import { generateVAPIDKeys } from "web-push";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";

// Exercise the same wire contract with either implementation.
const native = process.env.LOGIOS_RUST_BINARY;
const runtime = native || process.execPath;
function cli(name, ...args) {
  return native ? [name, ...args] : ["server/" + name + ".mjs", ...args];
}

test("private install, login, connectors, media, persistent state and revocation", async (t) => {
  let audioRequests = 0;
  const mock = createServer((req, res) => {
    if (req.url === "/v1/audio/transcriptions") ++audioRequests;
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        ok: true,
        data: [{ id: "hermes-agent" }],
        text: "test audio",
        choices: [{ message: { content: "test reply" } }],
      }),
    );
  }).listen(0, "127.0.0.1");
  await once(mock, "listening");
  t.after(() => mock.close());
  const port = createServer().listen(0, "127.0.0.1");
  await once(port, "listening");
  const PORT = String(port.address().port);
  port.close();
  const env = {
    PATH: process.env.PATH,
    PORT,
    LOGIOS_HOME: mkdtempSync(join(tmpdir(), "logios-check-")),
  };
  env.LOGIOS_T3_REPORT = join(env.LOGIOS_HOME, "synthetic-report.json");
  const midnight = new Date().setHours(0, 0, 0, 0);
  const marker = "dashboard-only-fixture";
  writeFileSync(env.LOGIOS_T3_REPORT, JSON.stringify({
    midnight, at: Date.now(), startedToday: 1, settledTotal: 0,
    threads: [{ id: "thread", title: "Work", other: marker, note: { extra: marker } }],
    totals: { [midnight]: { codex: 27, private: { value: marker } } },
    projects: [{ project: "One", tokens: 27, path: marker }],
    peers: [{ id: "peer", name: "Phone", sessions: [{ title: marker }] }],
    limits: [{ id: "plan", provider: "test", extra: marker, windows: [{ label: "Week", extra: marker }] }],
  }));
  const api = (path, init) =>
    fetch("http://127.0.0.1:" + PORT + "/api/" + path, init);
  let child;
  async function start() {
    child = spawn(runtime, native ? ["serve"] : ["server/index.mjs"], {
      env,
      stdio: "inherit",
    });
    for (let i = 0; i < 80; i++) {
      if (await api("health").catch(() => false)) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw Error("Startup failed");
  }
  t.after(() => child.kill());
  await start();
  const key = execFileSync(runtime, cli("key"), {
    env,
    encoding: "utf8",
  }).trim();
  const login = await api("login", {
    method: "POST",
    body: JSON.stringify({ key }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const headers = { cookie };
  const startup = async () => (await api("services?startup=1", { headers })).json();
  assert.ok(Array.isArray((await startup()).services));
  assert.equal((await api("services?startup=1")).status, 401);
  assert.equal((await api("snapshot")).status, 401);
  assert.equal((await api("push/web")).status, 401);
  const pushConfig = async () => (await api("push/web", { headers })).json();
  const { publicKey } = await pushConfig();
  assert.deepEqual(await pushConfig(), { publicKey, enabled: false, count: 0 });
  const registered = await api("push/web", {
    headers,
    method: "PUT",
    body: JSON.stringify({
      publicKey,
      subscription: {
        endpoint: "https://web.push.apple.com/test",
        keys: {
          auth: randomBytes(16).toString("base64url"),
          p256dh: generateVAPIDKeys().publicKey,
        },
      },
    }),
  });
  assert.equal(registered.status, 200);
  assert.equal((await pushConfig()).count, 1);
  const browser = registered.headers.get("set-cookie").split(";")[0];
  const secondLogin = await api("login", {
    method: "POST",
    body: JSON.stringify({ key }),
  });
  const other = secondLogin.headers.get("set-cookie").split(";")[0];
  assert.notEqual(cookie, other);
  const snapshot = async (cookie, path = "snapshot") => (await api(path, { headers: { cookie } })).json();
  const first = (await snapshot(cookie)).browserScope;
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal((await snapshot(cookie)).browserScope, first);
  assert.notEqual((await snapshot(other)).browserScope, first);
  const phone = await snapshot(cookie, "snapshot?view=phone");
  assert(!("browserScope" in phone) && !("overview" in phone));
  assert.equal((await snapshot(cookie)).threads[0].other, marker);
  assert(!JSON.stringify(phone).includes(marker));
  assert.deepEqual(phone.threads[0], { id: "thread", title: "Work" });
  assert.equal(phone.machines[1].name, "Phone");
  assert.deepEqual(phone.usage.at(-1).tokens, { codex: 27 });
  assert.deepEqual(phone.subscriptions.find(s => s.id === "plan").windows, [{ label: "Week" }]);
  assert.equal((await api("snapshot", { headers: { cookie, authorization: "Bearer " + key } })).status, 401);
  assert.equal(
    (
      await api("logout", {
        method: "POST",
        headers: { cookie: cookie + "; " + browser },
      })
    ).status,
    200,
  );
  assert.equal((await api("snapshot", { headers: { cookie } })).status, 401);
  headers.cookie = other;
  assert.equal((await pushConfig()).count, 0);
  assert.equal(
    (
      await api("services", {
        headers: { cookie, origin: "https://example.org" },
      })
    ).status,
    403,
  );
  const ticket = execFileSync(runtime, native ? ["ticket"] : cli("key", "ticket"), {
    env,
    encoding: "utf8",
  }).trim();
  const pending = readFileSync(join(env.LOGIOS_HOME, "setup-ticket"), "utf8");
  assert(!pending.includes(ticket));
  assert.match(JSON.parse(pending).proof, /^[a-f0-9]{64}$/);
  assert.equal((await api("login", { method: "POST", body: JSON.stringify({ ticket: JSON.parse(pending).proof }) })).status, 401);
  const redeem = () =>
    api("login", { method: "POST", body: JSON.stringify({ ticket }) });
  assert.equal((await redeem()).status, 200);
  assert.equal((await redeem()).status, 401);
  const write = (path, data, method = "PUT") =>
    api(path, { method, headers, body: JSON.stringify(data) });
  assert.equal(
    (await write("schedule", { times: ["25:03"], zone: "UTC" })).status,
    400,
  );
  assert.equal(
    (await write("schedule", { times: ["08:30"], zone: "Europe/Amsterdam" }))
      .status,
    200,
  );
  assert.equal(
    (
      await write(
        "push/widgets/register",
        { token: "a".repeat(64), env: "sandbox" },
        "POST",
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await write("widgets/demo", {
        title: "Note",
        html: '<script>unsafe()</script><h1 onclick="unsafe()">Focus</h1><p>One thing</p>',
      })
    ).status,
    200,
  );
  const preview = await write(
    "widgets/preview",
    { html: "Title", size: "small", scheme: "light" },
    "POST",
  );
  assert.equal(preview.headers.get("content-type"), "image/png");
  assert.equal(Buffer.from(await preview.arrayBuffer()).readUInt32BE(16), 510);
  assert.equal(
    (await write("widgets/preview", { html: "   ", size: "small" }, "POST"))
      .status,
    400,
  );
  const page = await (await api("widgets/demo/page", { headers })).text();
  assert.match(page, /Focus/);
  assert.doesNotMatch(page, /unsafe|script|onclick/);
  const png = Buffer.from(
    await (
      await api("widgets/demo/image?family=medium", { headers })
    ).arrayBuffer(),
  );
  assert.equal(png.toString("ascii", 1, 4), "PNG");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1092, 510]);
  assert.equal(
    (await write("home/widgets", { items: [{ id: "demo", size: "large" }] }))
      .status,
    200,
  );
  assert.equal(
    (await write("home/widgets", { items: [{ id: "gone", size: "small" }] }))
      .status,
    400,
  );
  assert.equal(
    (
      await write(
        "chat",
        { id: "test-media", text: "photo", images: ["https://example.org"] },
        "POST",
      )
    ).status,
    400,
  );
  const put = (id, data) =>
    api("services/" + id, {
      headers,
      method: "PUT",
      body: JSON.stringify(data),
    });
  for (const url of [
    "file:///tmp",
    "http://example.org",
    "https://" + "user:pass@example.org",
    "https://example.org/?token=x",
  ]) {
    assert.equal((await put("hermes", { url })).status, 400);
  }
  for (const id of ["speech", "hermes"]) {
    assert.equal(
      (
        await put(id, {
          url: "http://127.0.0.1:" + mock.address().port,
          secret: key,
        })
      ).status,
      200,
    );
  }
  assert(!(await (await api("services", { headers })).text()).includes(key));
  const form = new FormData();
  form.set("file", new Blob(["sample"]), "sample.wav");
  assert.equal(
    (
      await (
        await api("transcribe", { method: "POST", headers, body: form })
      ).json()
    ).text,
    "test audio",
  );
  const info = await (await api("chat/models", {headers})).json();
  assert.equal(info.chatStatus, "unselected");
  const options = await (await api("chat/models?view=phone", { headers })).json();
  assert.deepEqual(Object.keys(options).sort(), ["current", "efforts", "models", "provider", "routes"]);
  assert.deepEqual(options.routes, { vision: info.routes.vision });
  assert.deepEqual(options.models, info.models.map(({ id, label }) => ({ id, label })));
  assert.equal((await write("models",{...info.routes,chat:"hermes"})).status,200);
  const chat = await api("chat", {
    headers,
    method: "POST",
    body: JSON.stringify({ id: "run1", text: "Hi" }),
  });
  assert.match(await chat.text(), /test reply/);
  assert.match(
    await (await api("chat/runs/run1", { headers })).text(),
    /test reply/,
  );
  assert.equal((await api("ready", { headers, method: "POST" })).status, 200);
  assert.deepEqual(await startup(), { ready: true });
  child.kill();
  await once(child, "exit");
  env.LOGIOS_SERVICES = "voice";
  env.SPEECH_KEY = randomBytes(32).toString("hex");
  await start();
  // A phone paired to the stack must never inherit the custom web speech route.
  // Buffer this tiny fixture in one write. When the board rejects headers
  // immediately, streaming multipart chunks can race the 401 on Linux.
  const clip = new Response(form);
  const bytes = await clip.arrayBuffer();
  const paired = (token) => fetch("http://127.0.0.1:" + PORT + "/v1/audio/transcriptions", {
    method: "POST", body: bytes,
    headers: { authorization: "Bearer " + token, "content-type": clip.headers.get("content-type") },
  });
  assert.equal((await paired(key)).status, 401);
  assert.equal((await paired(env.SPEECH_KEY)).status, 409);
  assert.equal(audioRequests, 1);
  assert.equal((await pushConfig()).publicKey, publicKey);
  assert.equal((await (await api("services", { headers })).json()).ready, true);
  assert.equal(
    (await (await api("widgets", { headers })).json()).home[0].size,
    "large",
  );
  assert.equal(
    (await (await api("services", { headers })).json()).preferences.schedule
      .times[0],
    "08:30",
  );
  execFileSync(runtime, native ? ["rotate"] : cli("key", "rotate"), {
    env,
    stdio: "ignore",
  });
  assert.equal((await api("snapshot", { headers })).status, 401);
  const renewed = execFileSync(runtime, cli("key"), {
    env,
    encoding: "utf8",
  }).trim();
  const updated = await api("push/web", {
    headers: { authorization: "Bearer " + renewed },
  });
  assert.notEqual((await updated.json()).publicKey, publicKey);
  assert.equal(
    (await api("snapshot", { headers: { authorization: "Bearer " + key } }))
      .status,
    401,
  );
});

test("draft approval is bound to the exact phone, revision, body and action", async () => {
  const { createHash, generateKeyPairSync, sign } = await import("node:crypto");
  process.env.LOGIOS_HOME = mkdtempSync(join(tmpdir(), "logios-phone-"));
  const { authorize } = await import("../server/drafts.mjs");
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const der = publicKey.export({ format: "der", type: "spki" });
  const hash = (v) => createHash("sha256").update(v).digest("hex");
  const draft = { id: "draft1", base: "revision1" };
  const body = "Signed message";
  const signedAt = Date.now();
  const data = [
    "logios-draft-v1",
    "send",
    draft.id,
    draft.base,
    hash(body),
    signedAt,
  ].join("\n");
  const input = {
    action: "send",
    device: hash(der).slice(0, 16),
    base: draft.base,
    body,
    signedAt,
    signature: sign("sha256", Buffer.from(data), privateKey).toString("base64"),
  };
  assert(authorize(draft, input, der));
  for (const change of [
    { action: "delete" },
    { body: "changed" },
    { device: "other" },
    { base: "changed" },
    { signedAt: 0 },
  ])
    assert(!authorize(draft, { ...input, ...change }, der));
});

test("T3 report reads thread metadata without including payloads or workspace paths", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { mkdirSync, readFileSync } = await import("node:fs");
  const dir = mkdtempSync(join(tmpdir(), "logios-t3-"));
  mkdirSync(join(dir, "userdata"));
  const db = new DatabaseSync(join(dir, "userdata/statev2.sqlite"));
  db.exec(`
    CREATE TABLE orchestration_v2_projection_threads(thread_id,title,payload_json,created_at,updated_at,project_id,deleted_at,archived_at);
    CREATE TABLE orchestration_v2_projection_runs(thread_id,status,ordinal);
    CREATE TABLE projection_projects(project_id,title,workspace_root,deleted_at);
    INSERT INTO projection_projects VALUES('one','Project','/private/workspace',NULL);
    INSERT INTO orchestration_v2_projection_threads VALUES('id','Check setup','{"private":"not-for-export"}','2026-01-02','2026-01-02','one',NULL,NULL);
    INSERT INTO orchestration_v2_projection_runs VALUES('id','running',1);
  `);
  db.close();
  const { writeFileSync } = await import("node:fs");
  mkdirSync(join(dir, "caches"));
  writeFileSync(
    join(dir, "caches/codex.json"),
    JSON.stringify({
      enabled: true,
      auth: { status: "authenticated", label: "Pro not-for-export" },
      usageLimits: {
        checkedAt: new Date(),
        windows: [{ id: "week", usedPercent: 35 }],
      },
    }),
  );
  const row = [Date.now(), 0, 0, 10, 0, 5, 2, 0, "event"];
  writeFileSync(
    join(dir, "userdata/usage-scan-cache-v1.json"),
    JSON.stringify({
      files: { "not-for-export": { p: "codex", r: [row, row] } },
    }),
  );
  const out = join(dir, "reports");
  execFileSync(runtime, cli("report"), {
    env: { LOGIOS_T3_DIR: dir, LOGIOS_REPORT_DIR: out },
  });
  const report = readFileSync(join(out, "threads.json"), "utf8");
  assert(
    !report.includes("not-for-export") &&
      !report.includes("/private/workspace"),
  );
  assert.equal(JSON.parse(report).limits[0].windows[0].used, 0.35);
  assert.equal(Object.values(JSON.parse(report).totals)[0].chatgpt, 17);
  assert.equal(JSON.parse(report).threads[0].status, "running");
});

test("one unavailable inbox leaves other accounts readable", async () => {
  process.env.LOGIOS_HOME = mkdtempSync(join(tmpdir(), "logios-accounts-"));
  const { collect, accountId } = await import("../server/mail.mjs");
  const accounts = ["A", "B", "C"].map((user) => ({
    host: "imap.example.org",
    user,
    secret: "not-for-export",
  }));
  const result = await collect(accounts, async ({ user }) => {
    if (user === "B") throw Error();
    return [{ receivedAt: user === "A" ? 1 : 2 }];
  });
  assert.deepEqual(
    result.mailboxes.map((m) => m.online),
    [true, false, true],
  );
  assert.deepEqual(
    result.rows.map((m) => m.account),
    [accountId(accounts[2]), accountId(accounts[0])],
  );
  assert(!JSON.stringify(result).includes("not-for-export"));
});
test("briefings use the configured local time and run once per minute", async () => {
  const { due } = await import("../server/briefings.mjs");
  const schedule = { times: ["08:00"], zone: "Europe/Amsterdam" };
  const at = Date.parse("2026-07-14T06:00:10Z");
  schedule.last = due(schedule, at);
  assert.equal(schedule.last, "2026-07-14T08:00");
  assert.equal(due(schedule, at + 15000), undefined);
  assert.equal(due(schedule, at + 86400000), "2026-07-15T08:00");
});

test("service overview only keeps recent checks and never exposes mailbox settings", async () => {
  const { overview, handledMail } = await import("../server/overview.mjs");
  const checks = [
    {
      id: "mail",
      status: "up",
      mailboxes: [{ online: false, user: "private" }],
    },
    { id: "n8n", status: "unknown" },
  ];
  const first = overview(checks, 100000, {});
  assert.equal(first.services.length, 1);
  assert.equal(first.services[0].partial, true);
  assert.equal(first.samples[0].up.mail, false);
  assert(!JSON.stringify(first).includes("private"));
  assert.equal(overview(checks, 100001, {}).samples.length, 1);
  assert.equal(overview(checks, 120000, {}).samples.length, 2);
  assert.equal(overview(checks, 1500000, {}).samples.length, 1);
  const items = handledMail(
    [
      { id: "a", subject: "First" },
      { id: "b", subject: "Second" },
      { id: "c", subject: "Third" },
    ],
    { a: "done", b: "waiting", c: "open" },
  );
  assert.deepEqual(
    items.map((i) => [i.id, i.entries[0].id]),
    [
      ["waiting", "b"],
      ["done", "a"],
    ],
  );
});

test("incremental replies handle UTF-8 boundaries, JSON fallbacks and interrupted streams", async () => {
  const { readReply } = await import("../server/stream.mjs");
  function response(value, type = "text/event-stream") {
    const bytes = new TextEncoder().encode(value);
    return new Response(
      new ReadableStream({
        start(controller) {
          for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
          controller.close();
        },
      }),
      { headers: { "Content-Type": type } },
    );
  }
  const updates = [];
  const part = 'data: {"choices":[{"delta":{"content":"Hey ☀"}}]}\r\n\r\n';
  assert.equal(
    await readReply(
      response(
        part +
          'data: {"choices":[{"delta":{"content":"!"}}]}\n\ndata: [DONE]\n\n',
      ),
      (text) => updates.push(text),
    ),
    "Hey ☀!",
  );
  assert.deepEqual(updates, ["Hey ☀", "Hey ☀!"]);
  assert.equal(
    await readReply(
      response(
        '{"message":{"content":"Ok"}}\n{"done":true}',
        "application/x-ndjson",
      ),
    ),
    "Ok",
  );
  assert.equal(
    await readReply(
      response(
        '{"choices":[{"message":{"content":"Ok"}}]}',
        "application/json",
      ),
    ),
    "Ok",
  );
  await assert.rejects(readReply(response(part)), /Interrupted/);
});
