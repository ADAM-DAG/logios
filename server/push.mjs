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
  state.devices = [
    ...state.devices.filter((d) => d.token !== token),
    { token, env },
  ].slice(-10);
  persist();
  return c.json({ ok: true });
}
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
async function send(device, body) {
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
        "apns-topic": bundle,
        "apns-push-type": "alert",
        authorization: "bearer " + data + "." + signature,
      });
      req.on("error", reject);
      req.on("response", (headers) => resolve(headers[":status"] === 200));
      req.end(
        JSON.stringify({
          aps: { alert: { title: "Logios", body }, sound: "default" },
          route: "home",
        }),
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
