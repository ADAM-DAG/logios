import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdtempSync, statSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import https from "node:https";
import { Hono } from "hono";
import { generateVAPIDKeys } from "web-push";

test("web-only alerts encrypt payloads, scope tests by browser and prune expired subscriptions", async (t) => {
  process.env.LOGIOS_HOME = mkdtempSync(join(tmpdir(), "logios-webpush-"));
  const { attachWebPush, webCount } = await import("../server/web-push.mjs");
  const { broadcast, hasAlerts, notify } = await import("../server/push.mjs");
  const sent = [];
  let status = 201;
  t.mock.method(https, "request", (options, cb) => {
    const req = new EventEmitter();
    req.write = (body) => sent.push({ options, body });
    req.end = () => {
      const res = new EventEmitter();
      res.statusCode = status;
      cb(res);
      res.emit("end");
    };
    return req;
  });
  const app = new Hono();
  attachWebPush(app);
  const api = (method = "GET", cookie = "", data, path = "") =>
    app.request("/api/push/web" + path, {
      method,
      headers: { cookie },
      body: JSON.stringify(data),
    });
  assert.equal(hasAlerts(), false);
  const { publicKey } = await (await api()).json();
  assert.equal(
    statSync(join(process.env.LOGIOS_HOME, "web-push.json")).mode & 0o777,
    0o600,
  );
  const keys = {
    auth: randomBytes(16).toString("base64url"),
    p256dh: generateVAPIDKeys().publicKey,
  };
  const add = (endpoint, cookie = "", key = publicKey, credentials = keys) =>
    api("PUT", cookie, {
      publicKey: key,
      subscription: { endpoint, keys: credentials },
    });
  for (const endpoint of [
    "https://127.0.0.1/x",
    "http://fcm.googleapis.com/x",
    "https://fcm.googleapis.com.evil.example/x",
    "https://foo.push.apple.com:4000/x",
    "https://foo@fcm.googleapis.com/x",
    "https://evilpush.apple.com/x",
  ]) {
    assert.equal((await add(endpoint)).status, 400);
  }
  const apple = "https://web.push.apple.com/example";
  assert.equal((await add(apple, "", "outdated")).status, 409);
  assert.equal(
    (await add(apple, "", publicKey, { ...keys, p256dh: "A".repeat(87) }))
      .status,
    400,
  );
  const register = async (endpoint, cookie) => {
    const res = await add(endpoint, cookie);
    assert.equal(res.status, 200);
    return res.headers.get("set-cookie").split(";")[0];
  };
  const old = await register(apple);
  const current = await register(apple);
  assert.equal(webCount(), 1);
  assert.equal(hasAlerts(), true);
  assert.equal((await api("POST", old, null, "/test")).status, 409);
  const other = await register("https://fcm.googleapis.com/fcm/send/test");
  assert.equal(webCount(), 2);
  assert.equal(
    (await (await api("POST", current, null, "/test")).json()).accepted,
    true,
  );
  assert.equal(sent.length, 1);
  assert.equal(sent[0].options.hostname, "web.push.apple.com");
  const headers = new Headers(sent[0].options.headers);
  assert.equal(headers.get("Content-Encoding"), "aes128gcm");
  assert.ok(headers.get("Authorization").startsWith("vapid "));
  assert.equal(sent[0].body.includes("Notifications are connected."), false);
  assert.deepEqual(await notify({ json: (x) => x }), { sent: 0 });
  assert.equal(sent.length, 1);
  assert.equal(await broadcast("You have new mail.", "mail"), 2);
  assert.equal(sent.length, 3);
  status = 503;
  assert.equal(await broadcast("Retry"), 0);
  assert.equal(webCount(), 2);
  status = 410;
  assert.equal(
    (await (await api("POST", current, null, "/test")).json()).accepted,
    false,
  );
  assert.equal(webCount(), 1);
  assert.equal((await (await api("GET", other)).json()).enabled, true);
  await api("DELETE", other);
  assert.equal(hasAlerts(), false);
});

test("notification taps open only local mail or home, with a fallback for malformed pushes", async () => {
  const events = {},
    shown = [],
    opened = [];
  const self = {
    location: { origin: "https://private.example" },
    addEventListener: (type, fn) => (events[type] = fn),
    registration: { showNotification: (title, options) => shown.push(options) },
    clients: {
      matchAll: async () => [],
      openWindow: (url) => opened.push(url),
    },
  };
  runInNewContext(
    readFileSync(new URL("../public/push-worker.js", import.meta.url), "utf8"),
    { self, URL },
  );
  let pending;
  const waitUntil = (p) => (pending = p);
  for (const route of ["mail", "https://elsewhere.example", null]) {
    events.push({
      data: {
        json: () => {
          if (!route) throw Error();
          return { route, body: "Update" };
        },
      },
      waitUntil,
    });
    await pending;
    events.notificationclick({
      notification: { ...shown.at(-1), close() {} },
      waitUntil,
    });
    await pending;
  }
  assert.equal(shown[2].body, "You have an update.");
  assert.deepEqual(
    opened,
    ["mail", "home", "home"].map(
      (route) => "https://private.example/#/" + route,
    ),
  );
});
