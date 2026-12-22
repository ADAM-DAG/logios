import http2 from "node:http2";
import { readFileSync } from "node:fs";
import { sign } from "node:crypto";
import { join } from "node:path";
import { home, state, persist, read } from "./state.mjs";

export async function registerPush(c) {
  const { token, env } = await c.req.json();
  if (
    !/^[a-f0-9]{32,256}$/i.test(token) ||
    !["sandbox", "production"].includes(env)
  )
    return c.json({ error: "Invalid device" }, 400);
  if (!read("apns.json", null))
    return c.json({ error: "Push is disabled" }, 409);
  const field = c.req.path.includes("/widgets/") ? "widgetDevices" : "devices";
  state[field] = [
    ...(state[field] ?? []).filter((d) => d.token !== token),
    { token, env },
  ].slice(-10);
  persist();
  return c.json({ ok: true });
}
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
async function send(device, body, type = "alert", payload) {
  const { team, keyId, bundle } = read("apns.json");
  const data =
    encode({ alg: "ES256", kid: keyId }) +
    "." +
    encode({ iss: team, iat: Math.floor(Date.now() / 1000) });
  const signature = sign("sha256", Buffer.from(data), {
    key: readFileSync(join(home, "apns.p8")),
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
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
        authorization: "bearer " + data + "." + signature,
      });
      req.on("error", reject);
      req.on("response", (headers) => resolve(headers[":status"] === 200));
      req.end(
        JSON.stringify(
          payload ?? {
            aps: { alert: { title: "Logios", body }, sound: "default" },
            route: "home",
          },
        ),
      );
    });
  } finally {
    client.destroy();
  }
}
export async function broadcast(body) {
  const outcomes = await Promise.allSettled(
    state.devices.map((device) => send(device, body)),
  );
  return outcomes.filter((r) => r.value === true).length;
}
export async function notify(c) {
  return c.json({ sent: await broadcast("Notifications are connected.") });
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
      preview: run.done ? run.text.slice(0, 160) : "",
      done: run.done,
      failed: run.failed,
      stopped: run.stopped ?? false,
    },
  };
  if (run.done) aps["dismissal-date"] = timestamp + 90;
  await send(device, null, "liveactivity", { aps });
}
