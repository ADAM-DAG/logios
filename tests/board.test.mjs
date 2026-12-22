import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";

test("private install, login, connectors, media, persistent state and revocation", async (t) => {
  const mock = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        ok: true,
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
  const api = (path, init) =>
    fetch("http://127.0.0.1:" + PORT + "/api/" + path, init);
  let child;
  async function start() {
    child = spawn(process.execPath, ["server/index.mjs"], {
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
  const key = execFileSync(process.execPath, ["server/key.mjs"], {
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
  assert.equal((await api("snapshot")).status, 401);
  assert.equal(
    (
      await api("services", {
        headers: { cookie, origin: "https://example.org" },
      })
    ).status,
    403,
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
    "https://user:pass@example.org",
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
  child.kill();
  await once(child, "exit");
  await start();
  assert.equal((await (await api("services", { headers })).json()).ready, true);
  execFileSync(process.execPath, ["server/key.mjs", "rotate"], {
    env,
    stdio: "ignore",
  });
  assert.equal((await api("snapshot", { headers })).status, 401);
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
  const out = join(dir, "reports");
  execFileSync(process.execPath, ["server/report.mjs"], {
    env: { LOGIOS_T3_DIR: dir, LOGIOS_REPORT_DIR: out },
  });
  const report = readFileSync(join(out, "threads.json"), "utf8");
  assert(
    !report.includes("not-for-export") &&
      !report.includes("/private/workspace"),
  );
  assert.equal(JSON.parse(report).threads[0].status, "running");
});
