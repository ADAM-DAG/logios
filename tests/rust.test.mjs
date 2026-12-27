import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { createServer, request } from "node:http";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const binary = process.env.LOGIOS_RUST_BINARY;
const native = (name, fn) => test(name, { skip: !binary }, fn);
const hash = (data) => createHash("sha256").update(data).digest("hex");

async function board(t, settings = {}, overrides = {}) {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const PORT = String(socket.address().port);
  const home = mkdtempSync(join(tmpdir(), "logios-rust-contract-"));
  const env = { PORT, LOGIOS_HOME: home, PATH: process.env.PATH, ...overrides };
  const save = (name, value) =>
    writeFileSync(join(home, name), JSON.stringify(value), { mode: 0o600 });
  save("settings.json", { plugins: {}, drafts: {}, status: {}, ...settings });
  await new Promise((resolve) => socket.close(resolve));
  const child = spawn(binary, ["serve"], { env, stdio: "inherit" });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
  });
  const base = "http://127.0.0.1:" + PORT + "/api/";
  for (let i = 0; i < 80; i++) {
    if (await fetch(base + "health").catch(() => false)) break;
    await delay(50);
  }
  const run = (...args) => execFileSync(binary, args, { env, encoding: "utf8" }).trim();
  run("health");
  const authorization = "Bearer " + run("key");
  const api = (path, data, method, headers = {}) => fetch(base + path, {
    method: method || (data ? "POST" : "GET"),
    headers: { authorization, ...headers },
    body: data ? JSON.stringify(data) : undefined,
  });
  return { home, env, run, api };
}

native("Rust pairs one phone independently of the web dashboard", async (t) => {
  const host = "board.example.ts.net:8444";
  const user = "studio@example.invalid";
  const accounts = [{ host: "127.0.0.1", user, label: "Studio" }];
  const { run, api, home } = await board(t, { accounts }, { LOGIOS_PHONE_HOST: host });
  const pair = () => {
    const invite = JSON.parse(run("phone-pair"));
    assert.equal(invite.origin, "https://" + host);
    return invite.code;
  };
  const mobile = (path, token, body, extra) => new Promise((resolve, reject) => {
    const headers = { host, ...extra };
    if (token) headers.authorization = "Bearer " + token;
    const req = request({
      hostname: "127.0.0.1", port: 8788, path: "/api/" + path,
      headers, method: body ? "POST" : "GET",
    }, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, data }));
    });
    req.on("error", reject);
    req.end(body && JSON.stringify(body));
  });
  const claim = (code) => mobile("phone/claim", null, { code });
  const old = pair();
  const code = pair();
  assert.equal((await claim(old)).status, 401);
  const claims = await Promise.all([claim(code), claim(code)]);
  assert.deepEqual(claims.map((r) => r.status).sort(), [200, 401]);
  const { token } = JSON.parse(claims.find((r) => r.status === 200).data);
  assert.equal((await mobile("snapshot", run("key"))).status, 401);
  assert.equal((await api("snapshot", null, "GET", { authorization: "Bearer " + token })).status, 401);
  assert.equal((await mobile("login", token, {})).status, 404);
  assert.equal((await mobile("mail/approve", token, {})).status, 404);
  for (const extra of [{ origin: "https://" + host }, { cookie: "logios=test" }, { host: "localhost" }]) {
    assert.equal((await mobile("snapshot", token, null, extra)).status, 403);
  }
  for (const path of ["snapshot", "mail/workspace", "chat/models"]) {
    assert.equal((await mobile(path, token)).status, 200);
  }
  const summary = JSON.parse((await mobile("snapshot?fresh=1", token)).data);
  assert(!("overview" in summary));
  assert.doesNotMatch(JSON.stringify(summary), /127\.0\.0\.1/);
  const workspace = JSON.parse((await mobile("mail/workspace", token)).data);
  assert.deepEqual(Object.keys(workspace).sort(), ["boxes", "groups"]);
  assert.deepEqual(Object.keys(workspace.boxes[0]).sort(), ["id", "label", "sending", "user"]);
  for (const path of ["mail/assistant", "mail/pages", "mail/credentials", "chat/access", "mac-stats", "services"]) {
    assert.equal((await mobile(path, token)).status, 404);
    assert.equal((await mobile(path, token, {})).status, 404);
  }
  const account = hash(JSON.stringify([accounts[0].host, user])).slice(0, 20);
  const input = { account, to: "team@example.invalid", subject: "Notes", text: "Friday at 10?" };
  assert.equal((await mobile("mail/compose", token, input)).status, 404);
  assert.equal((await mobile("mail/new", null, input)).status, 401);
  assert.equal((await mobile("mail/new", token, { ...input, account: "f".repeat(20) })).status, 409);
  for (const change of [{ id: "1".repeat(32) }, { replyTo: "1".repeat(32) }, { subject: "x\nBcc: y" },
    { files: [] }, { doc: {} }, { to: input.to + ",two@example.invalid" }, { cc: "two@example.invalid" },
    { action: "send" }, { text: " " }, { text: "x".repeat(64001) }]) {
    assert.equal((await mobile("mail/new", token, { ...input, ...change })).status, 422);
  }
  const created = await mobile("mail/new", token, input);
  assert.equal(created.status, 200);
  const { draft } = JSON.parse(created.data);
  assert.equal(draft.kind, "new");
  assert.equal(draft.mailbox, user);
  for (const [key, value] of Object.entries(input)) assert.equal(draft[key], value);
  const path = "mail/drafts/" + draft.id;
  assert.equal((await mobile(path, token, { action: "send", base: draft.base })).status, 403);
  const savedDrafts = JSON.parse((await mobile("drafts", token)).data).drafts;
  assert.deepEqual(savedDrafts, [draft]);
  assert(!("doc" in draft) && !("html" in draft));
  assert(!readFileSync(join(home, "phone.json"), "utf8").includes(token));
  const expired = pair();
  const state = join(home, "phone.json");
  const saved = JSON.parse(readFileSync(state, "utf8"));
  writeFileSync(state, JSON.stringify({ ...saved, expires: 0 }));
  assert.equal((await claim(expired)).status, 401);
  assert.equal((await mobile("snapshot", token)).status, 200);
  const replacement = JSON.parse((await claim(pair())).data).token;
  assert.equal((await mobile("snapshot", token)).status, 401);
  assert.equal((await mobile("snapshot", replacement)).status, 200);
  const pending = pair();
  run("phone-revoke");
  assert.equal((await claim(pending)).status, 401);
  assert.equal((await mobile("snapshot", replacement)).status, 401);
});

native("Rust rejects unsigned, modified, expired and replayed draft actions", async (t) => {
  const id = "b".repeat(32);
  const base = randomBytes(32).toString("hex");
  const { api, run } = await board(t, {
    drafts: { [id]: { id, base, text: "Old text", to: "sample@example.test" } },
  });
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const der = publicKey.export({ format: "der", type: "spki" });
  const device = hash(der).slice(0, 16);
  const registration = await api("mail/device", { key: der.toString("base64") });
  assert.deepEqual(await registration.json(), { id: device, trusted: false });
  const signed = (action, rev, signedAt = Date.now()) => {
    const body = "Approved text";
    const bytes = ["logios-draft-v1", action, id, rev, hash(body), signedAt].join("\n");
    const signature = sign("sha256", Buffer.from(bytes), privateKey).toString("base64");
    return { action, base: rev, device, body, signedAt, signature };
  };
  const submit = async (data) => (await api("mail/drafts/" + id, data)).status;
  const input = signed("update", base);
  assert.equal(await submit(input), 403);
  run("trust", device);
  assert.equal(await submit({ ...input, action: "delete" }), 403);
  assert.equal(await submit({ ...input, body: "Edited" }), 403);
  assert.equal(await submit(signed("update", base, Date.now() - 150000)), 403);
  assert.deepEqual((await Promise.all([submit(input), submit(input)])).sort(), [200, 403]);
  const { draft } = await (await api("drafts/" + id)).json();
  assert.equal(draft.text, input.body);
  assert.notEqual(draft.base, base);
  assert.equal(await submit(signed("send", draft.base)), 409);
  run("revoke");
  assert.equal(await submit(signed("delete", draft.base)), 403);
});

native("Rust history import is repeatable and rolls back incomplete or conflicting data", async (t) => {
  const { home, api, env } = await board(t);
  const rows = [
    { format: "logios-freescout-1", excluded: 1 },
    { kind: "case", id: 2, number: 84, status: 2, state: 2, customer: "a@example.test",
      subject: "Proof", mailbox: "b@example.test", stamp: 1000 },
    { kind: "message", id: 4, parent: 2, type: 1, state: 2, stamp: 1000,
      body: "<p>Ready &amp; <a href='https://example.org'>printed</a></p><script>hidden</script>" },
    { kind: "file", id: 8, parent: 4, name: "../test\n.txt", size: 5, data: "UHJvb2Y=" },
    { end: { case: 1, message: 1, file: 1 } }, { complete: true },
  ];
  const run = (mode = "apply", data = rows, policy = "strict") =>
    spawnSync(binary, ["import-mail", "fixture", mode, policy], {
      env, input: data.map((r) => JSON.stringify(r)).join("\n") + "\n",
    }).status;
  assert.equal(run("preview"), 0);
  assert(!existsSync(join(home, "mail-history.sqlite")));
  assert.equal(run(), 0);
  const path = "history/fixture%3A2";
  const get = async () => (await api(path)).json();
  const thread = await get();
  assert.equal(thread.messages[0].text, "Ready & printed (https://example.org)");
  assert.equal(thread.status, "waiting");
  assert.equal((await api(path + "/draft", { body: "test" })).status, 409);
  assert.equal((await api(path + "/status", { status: "done" }, "PUT")).status, 200);
  assert.equal(run(), 0);
  assert.equal((await get()).status, "done");
  const count = async (q) => (await (await api("history/search", { q })).json()).total;
  assert.equal(await count("printed"), 1);
  assert.equal(await count("%"), 0);
  rows[1].subject = "Updated";
  assert.notEqual(run("apply", rows.slice(0, -1)), 0);
  rows[3].data = null;
  assert.notEqual(run(), 0);
  assert.equal((await get()).subject, "Proof");
  assert.equal(run("apply", rows, "allow"), 0);
  const file = await api("history/files/fixture%3A8");
  assert.equal(await file.text(), "Proof");
  assert(!file.headers.get("content-disposition").includes("/"));
  assert.equal((await get()).subject, "Updated");
  rows[1].customer = "other@example.test";
  assert.notEqual(run("apply", rows, "allow"), 0);
  const summary = (await (await api("snapshot")).json()).overview.history;
  assert.equal(summary.files, 1);
  assert.equal(summary.messages, 1);
});

native("Rust restricts connector output, follows no redirects and isolates profiles", async (t) => {
  const { api, run, env } = await board(t);
  const fixture = createServer((req, res) => {
    if (req.url === "/redirect") {
      res.writeHead(302, { location: "/" });
      return res.end();
    }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ stats: { running: 12 }, ignored: "private-value" }));
  }).listen(0, "127.0.0.1");
  await once(fixture, "listening");
  t.after(() => { if (fixture.listening) fixture.close(); });
  const url = "http://127.0.0.1:" + fixture.address().port;
  const data = { name: "Local service", url, mode: "json", fields: "Running = stats.running" };
  const put = (changes) => api("services/custom-local", { ...data, ...changes }, "PUT");
  assert.equal((await put({ endpoint: url + "/redirect" })).status, 422);
  assert.equal((await put({ endpoint: "https://example.test" })).status, 400);
  assert.equal((await put({})).status, 200);
  const snapshot = await (await api("snapshot")).json();
  assert.ok(snapshot.overview.panels["custom-local"]);
  assert(!JSON.stringify(snapshot).includes("private-value"));
  assert.equal(JSON.parse(run("service-client", "list")).services[0].id, "custom-local");
  assert.equal((await api("snapshot", null, "GET", { origin: "null" })).status, 403);
  assert.equal((await api("snapshot", null, "GET", { origin: "https://unrelated.test" })).status, 403);
  assert.equal((await api("schedule", { times: ["10:00"], zone: "invalid" }, "PUT")).status, 400);
  const secondPort = String(fixture.address().port);
  await new Promise((resolve) => fixture.close(resolve));
  const result = spawnSync(binary, ["serve"], {
    env: { ...env, PORT: secondPort }, timeout: 1500,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr.toString(), /profile is already running/);
});

native("Mac companion binds a private local port and exits when its owner closes", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "logios-companion-"));
  const child = spawn(binary, ["companion"], {
    env: { LOGIOS_HOME: home, HOST: "0.0.0.0", LOGIOS_PORT: "1" },
  });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  const exited = once(child, "exit");
  const [chunk] = await once(child.stdout, "data");
  const url = new URL(chunk.toString().trim());
  assert.equal(url.hostname, "127.0.0.1");
  assert.notEqual(url.port, "1");
  assert.match(url.hash, /^#ticket=[a-f0-9]{64}$/);
  const login = () => fetch(url.origin + "/api/login", {
    method: "POST",
    headers: { "content-type": "application/json", origin: url.origin },
    body: JSON.stringify({ ticket: url.hash.slice(8) }),
  });
  assert.equal((await login()).status, 200);
  assert.equal((await login()).ok, false);
  child.stdin.end();
  assert.equal((await exited)[0], 0);
});

native("Owner-selected proofreading, dictation and n8n use the configured provider", async (t) => {
  const sent = [];
  const server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/api/tags") return res.end(JSON.stringify({models: [{name:"local-model"}]}));
    if (req.url === "/v1/models") return res.end(JSON.stringify({data: [{id:"other-model"}]}));
    if (req.url === "/healthz" || req.url === "/health") return res.end("{}");
    if (req.url === "/api/v1/workflows?limit=100") {
      assert.equal(req.headers["x-n8n-api-key"], "test-key");
      return res.end(JSON.stringify({data: [{active:true}, {active:false}]}));
    }
    const parts = [];
    for await (const chunk of req) parts.push(chunk);
    const body = Buffer.concat(parts).toString();
    if (req.url === "/v1/audio/transcriptions") {
      assert.equal(req.headers.authorization, "Bearer speech-test");
      assert.match(body, /placeholder/);
      sent.push("dictation");
      return res.end(JSON.stringify({text: "Hello."}));
    }
    assert.equal(req.url, "/v1/chat/completions");
    const {model, messages, stream, tools} = JSON.parse(body);
    if (model === "other-model") assert.equal(req.headers.authorization, "Bearer test-key");
    assert.equal(stream, false);
    assert.equal(tools, undefined);
    assert.equal(messages[0].role, "system");
    assert.deepEqual(messages[1], {role: "user", content:"hello."});
    sent.push(model);
    res.end(JSON.stringify({choices: [{message: {content:"Hello."}}]}));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port;
  const {env, api} = await board(t);
  for (const [name, secret] of [
    ["n8n", "test-key"], ["ollama", ""], ["compatible", "test-key"], ["speech", "speech-test"],
  ]) {
    const response = await api("services/" + name, {url, secret}, "PUT");
    assert.equal(response.status, 200, name + " " + await response.text());
  }
  async function run(cmd, message = "", ok = true) {
    const proc = spawn(binary, [cmd], {env});
    const result = once(proc, "close");
    proc.stdin.end(typeof message === "string" ? message : JSON.stringify(message));
    let out = "";
    for await (const chunk of proc.stdout) out += chunk;
    assert.equal((await result)[0] === 0, ok, cmd);
    assert(!out.includes("test-key") && !out.includes("speech-test"));
    if (ok) return JSON.parse(out);
    assert.equal(out, "");
  }
  const choices = await run("writing-models");
  assert.deepEqual(choices.map(m => m.id), ["local:local-model", "compatible:other-model"]);
  for (const choice of choices) {
    const input = {...choice, command: "proofread", text: "hello."};
    assert.deepEqual(await run("proofread", input), {text: "Hello."});
    await run("proofread", {...input, url: url + "/changed"}, false);
    await run("proofread", {...input, id:"hermes"}, false);
    await run("proofread", {...input, command:"unknown"}, false);
  }
  const speech = await (await api("services/speech")).json();
  assert.equal(speech.status, "up");
  assert.equal(speech.managed, false);
  assert(!JSON.stringify(speech).includes("speech-test"));
  assert.equal((await api("transcribe/whisper", {}, "POST")).status, 409);
  assert.deepEqual(await run("speech-provider"), {url});
  const payload = "\nmultipart/form-data; boundary=example\n--example\r\nplaceholder\r\n--example--";
  await run("dictate", url + "/changed" + payload, false);
  assert.deepEqual(await run("dictate", url + payload), {text:"Hello."});
  assert.deepEqual(sent, ["local-model", "other-model", "dictation"]);
});

native("Rust keeps mail separate from Hermes chat, including on failure", async (t) => {
  const calls = [];
  let offline = false;
  const provider = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/api/tags")
      return res.end(JSON.stringify({ models: [{ name: "mail-local" }] }));
    if (req.url.endsWith("/models")) {
      const id = req.url.startsWith("/p/") ? "chat-model" : "mail-api";
      return res.end(JSON.stringify({ data: [{ id }] }));
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    const { model } = JSON.parse(body);
    calls.push([model, !!req.headers["x-hermes-session-id"]]);
    if (offline) res.statusCode = 503;
    res.end(JSON.stringify({ choices: [{ message: { content: "LOGIOS" } }] }));
  }).listen(0, "127.0.0.1");
  t.after(() => provider.close());
  await once(provider, "listening");
  const url = "http://127.0.0.1:" + provider.address().port;
  const mailbox = { host: "127.0.0.1", user: "mail@example.invalid" };
  const account = hash(JSON.stringify([mailbox.host, mailbox.user])).slice(0, 20);
  const { api } = await board(t, {
    accounts: [mailbox],
    drafts: { demo: { account } },
    plugins: {
      hermes: { url: url + "/p/chat" },
      ollama: { url },
      compatible: { url: url + "/v1" },
    },
  });
  async function setMail(mail) {
    const routes = { chat: "hermes", vision: "off", mail };
    assert.equal((await api("models", routes, "PUT")).status, 200);
    assert.deepEqual((await (await api("chat/models")).json()).routes, routes);
  }
  const draft = () => api("mail/drafts/demo/write", { current: "Sample text" });
  await setMail("local:mail-local");
  assert.equal((await draft()).status, 403);
  assert.equal((await api("mail/drafts/missing/write", { current: "Sample" })).status, 404);
  for (const key of ["read", "draft", "account-" + account]) {
    const { entries, revision } = await (await api("chat/access")).json();
    assert.equal(entries.find((e) => e.key === key).mode, "ask");
    assert.equal((await draft()).status, 403);
    assert.equal((await api("chat/access", { key, mode: "allow", revision }, "PUT")).status, 200);
  }
  const stale = await api("chat", {
    id: "stale-photo", text: "Sample", model: "compatible:mail-api",
    images: ["data:image/png;base64,QQ=="],
  });
  assert.match(await stale.text(), /"failed":true/);
  assert.deepEqual(calls, []);
  assert.equal((await api("models/test", { id: "hermes" })).status, 200);
  assert.equal((await draft()).status, 200);
  await setMail("compatible:mail-api");
  assert.equal((await draft()).status, 200);
  offline = true;
  assert.equal((await draft()).ok, false);
  await setMail("off");
  assert.equal((await draft()).ok, false);
  assert.deepEqual(calls, [
    ["chat-model", true], ["mail-local", false], ["mail-api", false], ["mail-api", false],
  ]);
});

native("setup suggestions stay private, require a model and cannot change existing routes", async (t) => {
  const calls = [];
  const provider = createServer(async (req,res)=>{
    res.setHeader("Content-Type","application/json");
    if (req.url === "/v1/models") {
      if(req.headers.authorization!=="Bearer fixture-secret") {
        res.statusCode=401;
        return res.end("sensitive provider error");
      }
      return res.end(JSON.stringify({data:[{id:"gateway"}]}));
    }
    let raw = "";
    for await(const part of req) raw+=part;
    calls.push(JSON.parse(raw));
    assert.ok(req.headers["x-hermes-session-id"]);
    const content = [
      '["chat","inbox"]', '["chat","run-command"]',
      '{"gitea":"install","mail":"connect"}',
      '{"gitea":"install","mail":"install"}',
      '{"gitea":"install","mail":"connect","kuma":"install"}',
      '{"gitea":"run-command","mail":"connect"}',
      '{"mail":"connect"}',
    ][calls.length - 1];
    res.end(JSON.stringify({choices:[{message:{content}}]}));
  }).listen(0,"127.0.0.1");
  t.after(()=>provider.close());
  await once(provider,"listening");
  const url="http://127.0.0.1:"+provider.address().port;
  const {api} = await board(t,{
    plugins:{hermes:{url,secret:"fixture-secret"}},
    drafts:{demo:{text:"confidential mail"}},
    routes:{chat:"hermes",mail:"off",vision:"off"},
  });
  const denied = await api("services/hermes", {url:url+"/v1",secret:"wrong"}, "PUT");
  assert.equal(denied.status,422);
  const detail = await denied.text();
  assert.match(detail,/API_SERVER_KEY/);
  assert.doesNotMatch(detail,/sensitive provider error|wrong/);
  const goal = "Connect my inbox.";
  const id = "hermes";
  for (const bad of [{goal},{id:"missing",goal},{id,goal:" "},{id,goal:"a".repeat(601)}]) {
    assert.equal((await api("models/setup",bad)).status,422);
  }
  assert.equal(calls.length,0);
  assert.deepEqual(await (await api("models/setup",{goal,id})).json(),{features:["chat","inbox"]});
  assert.equal(calls[0].messages.length,1);
  assert.doesNotMatch(JSON.stringify(calls), /confidential mail|fixture-secret|127.0.0.1/);
  const invalid = await api("models/setup",{goal,id});
  assert.equal(invalid.status,422);
  assert.doesNotMatch(await invalid.text(),/run-command/);
  assert.equal((await api("models/setup",{id,mail:true,chat:true},"PUT")).status,409);
  assert.equal((await (await api("chat/models")).json()).routes.mail,"off");
  assert.equal((await api("models/setup",{id,mail:true},"PUT")).status,200);
  assert.deepEqual((await (await api("chat/models")).json()).routes,{chat:"hermes",mail:"hermes",vision:"off"});
  const tasks={gitea:"choose",mail:"connect"};
  const request = body => api("models/setup-plan",{id,...body});
  for(const body of [{tasks:{}},{tasks:{mail:"choose"}},{tasks:{secret:"manual"}},{tasks,note:"x".repeat(601)}]){
    assert.equal((await request(body)).status,422);
  }
  assert.equal(calls.length,2);
  assert.deepEqual(await (await request({tasks})).json(),{actions:{gitea:"install",mail:"connect"}});
  assert.equal(calls[2].messages.length,1);
  assert.doesNotMatch(JSON.stringify(calls[2]),/fixture-secret|127.0.0.1|confidential mail/);
  for(let n=0;n<4;n++) assert.equal((await request({tasks})).status,422);
  assert.equal(calls.length,7);
});

native("Hermes picker uses the authenticated inventory and sends a provider with each explicit model", async (t) => {
  const calls = [];
  let catalogs = 0;
  const provider = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/v1/models")
      return res.end(JSON.stringify({ data: [{ id: "hermes-agent" }, { id: "fast" }] }));
    if (req.url === "/api/model/options?include_unconfigured=false") {
      catalogs++;
      return res.end(JSON.stringify({
        provider: "nous", model: "openai/large",
        providers: [
          { slug: "other", authenticated: true, is_current: false, models: ["unexpected"] },
          { slug: "nous", authenticated: true, is_current: true,
            models: ["openai/large", "openai/small", "openai/small", "tiny:free", "fast", "off", "bad name", "fixture-key"],
            unavailable_models: ["off"], pricing: { internal: "hidden" } },
        ],
      }));
    }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const { provider, model, tool_choice, tools } = JSON.parse(raw);
    assert.deepEqual(tools, []);
    calls.push([provider, model, tool_choice, req.headers["x-hermes-session-id"]]);
    res.end(JSON.stringify({ choices: [{ message: { content: "ok" } }] }));
  }).listen(0, "127.0.0.1");
  t.after(() => provider.close());
  await once(provider, "listening");
  const url = "http://127.0.0.1:" + provider.address().port;
  const { api, home } = await board(t, {
    plugins: { hermes: { url, secret: "fixture-key" } },
    routes: { chat: "hermes", mail: "off", vision: "off" },
  });
  const catalog = await (await api("chat/models")).json();
  assert.equal(catalog.current, "hermes");
  assert.match(catalog.models[0].label, /openai\/large/);
  const pick = "hermes:pick/nous/";
  assert.deepEqual(catalog.models.map((m) => m.id), [
    "hermes", "hermes:fast", pick + "openai/large", pick + "openai/small", pick + "tiny:free",
  ]);
  assert.doesNotMatch(JSON.stringify(catalog), /fixture-key|hidden|unexpected/);
  const send = async (model) => (await api("chat", {
    id: randomBytes(10).toString("hex"), text: "hello", session: "demo", model,
  })).text();
  assert.match(await send(pick + "openai/small"), /"failed":false/);
  assert.match(await send(pick + "tiny:free"), /"failed":false/);
  assert.match(await send(pick + "off"), /"failed":true/);
  assert.match(await send("hermes:pick/other/unexpected"), /"failed":true/);
  const scoped = calls[0][3];
  assert.match(scoped, /^logios-[a-f0-9]{64}$/);
  assert.deepEqual(calls, [
    ["nous", "openai/small", "none", scoped],
    ["nous", "tiny:free", "none", scoped],
  ]);
  const login = await api("login", { key: JSON.parse(readFileSync(join(home, "owner"))) });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const other = await api("chat", {
    id: "other-client", text: "hello", session: "demo", model: pick + "tiny:free",
  }, "POST", { authorization: "", cookie });
  assert.match(await other.text(), /"failed":false/);
  assert.notEqual(calls[2][3], scoped);
  assert.doesNotMatch(calls[2][3], /demo|logios=/);
  assert.equal((await api("chat/runs/other-client")).status, 404);
  assert.equal(catalogs, 1);
  assert.equal((await (await api("chat/models")).json()).current, "hermes");
});
