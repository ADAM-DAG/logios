import http2 from "node:http2";
import { sendWeb, webCount } from "./web-push.mjs";
import { existsSync, readFileSync } from "node:fs";
import { createHmac, sign } from "node:crypto";
import { join } from "node:path";
import { home, key, state, persist, read } from "./state.mjs";

// Keep owner registrations interoperable with the native server. A Node
// preview never sends to registrations that require a separate phone pairing.
export function pushPairing() {
  return createHmac("sha256", key()).update("push:owner").digest("hex");
}

export function appleReady() {
  return !!read("apns.json", null) && existsSync(join(home, "apns.p8"));
}

export function hasAlerts() {
  return (state.devices.length > 0 && appleReady()) || webCount() > 0;
}

export async function registerPush(c) {
  const { token, env } = await c.req.json();
  if (
    !/^[a-f0-9]{32,256}$/i.test(token) ||
    !["sandbox", "production"].includes(env)
  )
    return c.json({ error: "Invalid device" }, 400);
  if (!appleReady()) return c.json({ error: "Push is disabled" }, 409);
  const field = c.req.path.includes("/widgets/") ? "widgetDevices" : "devices";
  state[field] = [
    ...(state[field] ?? []).filter((d) => d.token !== token),
    { token, env, pairing: pushPairing() },
  ].slice(-10);
  persist();
  return c.json({ ok: true });
}
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
// Reuse a provider token for 45 minutes across alerts, widgets and Live Activities.
let cached;
function providerToken(team, keyId) {
  const now = Math.floor(Date.now() / 1000);
  if (
    cached?.team === team &&
    cached.keyId === keyId &&
    now >= cached.at &&
    now - cached.at < 2700
  )
    return cached.token;
  const data =
    encode({ alg: "ES256", kid: keyId }) +
    "." +
    encode({ iss: team, iat: now });
  const signature = sign("sha256", Buffer.from(data), {
    key: readFileSync(join(home, "apns.p8")),
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  cached = { team, keyId, at: now, token: data + "." + signature };
  return cached.token;
}
async function send(device, body, type = "alert", payload, route = "home") {
  if (device.pairing !== pushPairing()) return false;
  const { team, keyId, bundle } = read("apns.json");
  const token = providerToken(team, keyId);
  const host =
    device.env === "sandbox"
      ? "api.sandbox.push.apple.com"
      : "api.push.apple.com";
  const client = http2.connect("https://" + host);
  try {
    return await new Promise((resolve, reject) => {
      client.on("error", reject);
      client.setTimeout(10000, () => client.destroy(Error("timeout")));
      const req = client.request({
        ":method": "POST",
        ":path": "/3/device/" + device.token,
        "apns-topic": type === "alert" ? bundle : bundle + ".push-type." + type,
        "apns-priority": type === "alert" ? "10" : "5",
        "apns-push-type": type,
        authorization: "bearer " + token,
      });
      req.on("error", reject);
      req.on("response", (headers) => resolve(headers[":status"] === 200));
      req.end(
        JSON.stringify(
          payload ?? {
            aps: { alert: { title: "Logios", body }, sound: "default" },
            route,
          },
        ),
      );
    });
  } finally {
    client.destroy();
  }
}
async function sendApple(body, route) {
  if (!appleReady()) return 0;
  const outcomes = await Promise.allSettled(
    state.devices.map((device) =>
      send(device, body, "alert", undefined, route),
    ),
  );
  return outcomes.filter((r) => r.value === true).length;
}
export async function broadcast(body, route = "home") {
  const [apple, web] = await Promise.allSettled([
    sendApple(body, route),
    sendWeb(body, route),
  ]);
  return (apple.value ?? 0) + (web.value ?? 0);
}
export async function notify(c) {
  return c.json({
    sent: await sendApple("Notifications are connected.", "home"),
  });
}

export async function pushWidgets() {
  return Promise.allSettled(
    (state.widgetDevices ?? []).map((d) =>
      send(d, null, "widgets", { aps: { "content-changed": true } }),
    ),
  );
}
export async function activity(device, run) {
  if (!device || !read("apns.json", null)) return;
  const timestamp = Math.floor(Date.now() / 1000);
  const aps = {
    timestamp,
    event: run.done ? "end" : "update",
    "content-state": {
      activity: run.done ? null : "Writing",
      preview: "",
      done: run.done,
      failed: run.failed,
      stopped: run.stopped ?? false,
    },
  };
  if (run.done) aps["dismissal-date"] = timestamp + 90;
  await send(device, null, "liveactivity", { aps });
}
