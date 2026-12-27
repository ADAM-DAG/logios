import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

test("model discovery, task routing and privacy boundaries", async (t) => {
  process.env.LOGIOS_HOME = mkdtempSync(join(tmpdir(), "logios-ai-"));
  const { state, read, randomKey } = await import("../server/state.mjs");
  const { managed, validate } = await import("../server/plugins.mjs");
  const { attachModels, resetRoutes } = await import("../server/models.mjs");
  const { complete, attach } = await import("../server/chat.mjs");
  const requests = [];
  let online = true;
  let localModels = [{ name: "custom:1b" }];
  let reply = "reply";
  const server = createServer(async (req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/p/work/v1/models")
      return res.end(
        JSON.stringify({ data: [{ id: "work" }, { id: "fast" }] }),
      );
    if (req.url === "/api/tags")
      return res.end(JSON.stringify({ models: localModels }));
    if (req.url === "/v1/models")
      return res.end(
        JSON.stringify({ data: online ? [{ id: "org/vision" }] : [] }),
      );
    let body = "";
    for await (const part of req) body += part;
    requests.push({
      url: req.url,
      headers: req.headers,
      body: JSON.parse(body),
    });
    res.end(
      JSON.stringify({
        status: "success",
        choices: [{ message: { content: reply } }],
      }),
    );
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  const secret = randomKey();
  state.plugins.hermes = validate("hermes", { url: url + "/p/work/", secret });
  state.plugins.ollama = validate("ollama", { url });
  state.plugins.compatible = validate("compatible", {
    url: url + "/v1/",
    secret,
  });
  assert.equal(validate("compatible", { url }).url, url + "/v1");
  assert.throws(() => validate("compatible", { url: "http://example.org/v1" }));
  assert.throws(() =>
    validate("compatible", { url: "https://example.org/v1?key=x" }),
  );
  const app = new Hono();
  attachModels(app);
  const api = (method, path, body) =>
    app.request("/api/" + path, { method, body: JSON.stringify(body) });
  const info = await (await api("GET", "chat/models")).json();
  assert.equal(info.current, null);
  assert.equal(info.chatStatus, "unselected");
  await assert.rejects(complete("hello", "one"));
  assert.equal(
    (await api("PUT", "models", { ...info.routes, chat: "hermes" })).status,
    200,
  );
  assert.equal(info.routes.mail, "off");
  assert(!JSON.stringify(info).includes(secret));
  await assert.rejects(complete("private"));
  await complete("hello", "one");
  assert.equal(requests[0].body.model, "work");
  assert.equal(requests[0].body.tool_choice, "none");
  assert.deepEqual(requests[0].body.tools, []);
  assert.equal(requests[0].headers["x-hermes-session-id"], "logios-one");
  const routes = {
    chat: "local:custom:1b",
    vision: "compatible:org/vision",
    mail: "hermes:fast",
  };
  assert.equal(
    (await api("PUT", "models", { ...routes, chat: "unknown" })).status,
    422,
  );
  assert.equal((await api("PUT", "models", routes)).status, 200);
  assert.deepEqual(read("settings.json").routes, routes);
  await complete("hello", "one");
  assert.equal(requests.at(-1).body.model, "custom:1b");
  assert.equal(requests.at(-1).headers.authorization, undefined);
  await complete("private");
  assert.equal(requests.at(-1).body.model, "fast");
  assert.equal(requests.at(-1).headers["x-hermes-session-id"], undefined);
  const images = ["data:image/png;base64,QQ=="];
  await complete("photo", "one", undefined, images);
  const photo = requests.at(-1);
  assert.equal(photo.headers.authorization, "Bearer " + secret);
  assert.equal(photo.url, "/v1/chat/completions");
  assert.equal(photo.body.messages[0].content[1].image_url.url, images[0]);
  assert.equal(photo.body.think, undefined);
  const before = requests.length;
  for (const stale of ["hermes", routes.chat]) {
    await assert.rejects(complete("photo", "one", undefined, images, stale), /destination changed/);
  }
  assert.equal(requests.length, before);
  assert.equal((await api("PUT", "models", { ...routes, vision: "hermes" })).status, 200);
  await complete("photo", "one", undefined, images, "hermes");
  assert.equal(requests.at(-1).url, "/p/work/v1/chat/completions");
  assert.equal((await api("PUT", "models", { ...routes, vision: routes.chat })).status, 200);
  await complete("photo", "one", undefined, images, routes.chat);
  assert.equal(requests.at(-1).url, "/api/chat");
  assert.equal((await api("PUT", "models", routes)).status, 200);
  online = false;
  await assert.rejects(complete("photo", "one", undefined, images));
  resetRoutes("hermes");
  await assert.rejects(complete("private"));
  assert.equal(requests.length, 6);
  const pull = (name) => api("POST", "models/download", { name });
  assert.equal((await pull("gemma3:1b")).status, 403);
  managed.ollama = { url };
  delete state.plugins.ollama;
  delete state.routes;
  managed.hermes = state.plugins.hermes;
  const custom = await (await api("GET", "chat/models")).json();
  assert.equal(custom.needsStarter, true);
  assert.deepEqual(custom.routes, {
    chat: "off",
    vision: "off",
    mail: "off",
  });
  await assert.rejects(complete("hello", "one"));
  for (const bad of ["example.com/model", "-option", "thing:cloud", "a/b"])
    assert.equal((await pull(bad)).status, 400);
  assert.equal((await pull("gemma3:1b")).status, 200);
  assert.deepEqual(requests.at(-1).body, { model: "gemma3:1b", stream: false });

  // The gateway can advertise a route without a working model behind it.
  const routesApp = new Hono();
  attach(routesApp);
  const probe = (id) =>
    routesApp.request("/api/models/test", {
      method: "POST",
      body: JSON.stringify({ id }),
    });
  const options = async () => (await api("GET", "chat/models")).json();
  localModels = [];
  const empty = await options();
  assert.equal(empty.chatStatus, "unselected");
  assert.ok(empty.starterTag);
  assert.equal(empty.current, null);
  assert.equal((await probe("hermes")).status, 422);
  localModels = [{ name: empty.starterTag }];
  assert.deepEqual((await options()).routes, custom.routes);
  assert.equal(
    (await api("PUT", "models", { ...custom.routes, chat: "hermes" })).status,
    200,
  );
  const installed = await options();
  assert.equal(installed.routes.chat, "hermes");
  assert.equal(installed.chatStatus, "untested");
  const count = requests.length;
  assert.equal((await probe("local:" + empty.starterTag)).status, 409);
  assert.equal(requests.length, count);
  reply = "Provider sign-in required: " + secret;
  const failed = await probe("hermes");
  assert.equal(failed.status, 422);
  assert.ok(!(await failed.text()).includes(secret));
  assert.equal((await options()).testedAt, null);
  reply = "LOGIOS";
  assert.equal((await probe("hermes")).status, 200);
  assert.equal(requests.at(-1).url, "/p/work/v1/chat/completions");
  assert.equal(requests.at(-1).body.messages.length, 1);
  assert.ok(requests.at(-1).body.messages[0].content.includes("LOGIOS"));
  assert.notEqual(requests.at(-1).headers["x-hermes-session-id"], "logios-one");
  assert.equal((await options()).chatStatus, "tested");
  assert.ok(read("settings.json").chatTest.at);
  reply = "No credentials";
  assert.equal((await probe("hermes")).status, 422);
  assert.equal((await options()).chatStatus, "untested");
  reply = "LOGIOS";
  assert.equal((await probe("hermes")).status, 200);
  const other = {
    chat: "local:" + empty.starterTag,
    vision: "off",
    mail: "off",
  };
  assert.equal((await api("PUT", "models", other)).status, 200);
  assert.equal((await options()).chatStatus, "untested");
  assert.equal((await probe(other.chat)).status, 200);
  localModels = [];
  assert.equal((await options()).chatStatus, "unavailable");
  resetRoutes("ollama");
  assert.equal((await options()).chatStatus, "off");
  assert.equal(state.chatTest, undefined);
});
