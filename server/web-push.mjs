import { ECDH, randomUUID } from "node:crypto";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { createRequire } from "node:module";
import { profile } from "./state.mjs";

const file = "web-push.json";
const require = createRequire(import.meta.url);
const cookie = "logios_browser";
const contact =
  process.env.LOGIOS_PUSH_CONTACT || "https://github.com/ADAM-DAG/logios";

// This file stays in the private board volume. Only the public key goes to clients.
function store() {
  const saved = profile.readPrivate(file);
  if (saved) return saved;
  const { generateVAPIDKeys } = require("web-push");
  const data = { keys: generateVAPIDKeys(), browsers: [] };
  profile.savePrivate(file, data);
  return data;
}

export function webCount() {
  return profile.readPrivate(file)?.browsers.length ?? 0;
}

function subscription(input) {
  try {
    const {
      endpoint,
      keys: { auth, p256dh },
    } = input;
    if (typeof endpoint !== "string" || endpoint.length > 4096) return;
    const url = new URL(endpoint);
    // Never let a submitted URL turn the owner server into a generic HTTP client.
    const host = url.hostname;
    if (
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password ||
      url.hash ||
      url.pathname === "/" ||
      !(
        host === "fcm.googleapis.com" ||
        host === "updates.push.services.mozilla.com" ||
        host.endsWith(".push.apple.com") ||
        host.endsWith(".notify.windows.com")
      )
    )
      return;
    if (
      typeof auth !== "string" ||
      !/^[\w-]{22}$/.test(auth) ||
      typeof p256dh !== "string" ||
      !/^[\w-]{87}$/.test(p256dh)
    )
      return;
    const point = Buffer.from(p256dh, "base64url");
    if (point[0] !== 4) return;
    ECDH.convertKey(point, "prime256v1");
    return { endpoint: url.href, keys: { auth, p256dh } };
  } catch {
    return;
  }
}

function forget(id) {
  const data = profile.readPrivate(file);
  if (!id || !data?.browsers.some((b) => b.id === id)) return;
  data.browsers = data.browsers.filter((b) => b.id !== id);
  profile.savePrivate(file, data);
}

export function forgetBrowser(c) {
  forget(getCookie(c, cookie));
  deleteCookie(c, cookie, { path: "/" });
}

async function deliver(browser, keys, body, route) {
  try {
    const { sendNotification } = require("web-push");
    await sendNotification(
      browser.subscription,
      JSON.stringify({ body, route }),
      {
        TTL: 900,
        timeout: 10000,
        vapidDetails: { subject: contact, ...keys },
      },
    );
    return true;
  } catch (error) {
    // Drop expired endpoints only. Never log the exception, which can include the URL.
    if ([404, 410].includes(error.statusCode)) forget(browser.id);
    return false;
  }
}

export async function sendWeb(body, route) {
  const data = profile.readPrivate(file);
  if (!data) return 0;
  const results = await Promise.all(
    data.browsers.map((b) => deliver(b, data.keys, body, route)),
  );
  return results.filter(Boolean).length;
}

export function attachWebPush(app) {
  app.get("/api/push/web", (c) => {
    const data = store();
    return c.json({
      publicKey: data.keys.publicKey,
      enabled: data.browsers.some((b) => b.id === getCookie(c, cookie)),
      count: data.browsers.length,
    });
  });
  app.put("/api/push/web", async (c) => {
    const input = await c.req.json();
    const sub = subscription(input.subscription);
    if (!sub)
      return c.json(
        { error: "Unsupported push provider or invalid browser subscription." },
        400,
      );
    const data = store();
    if (input.publicKey !== data.keys.publicKey)
      return c.json({ error: "Server key changed. Refresh Logios." }, 409);
    const old = getCookie(c, cookie);
    const id = randomUUID();
    data.browsers = data.browsers.filter(
      (b) => b.id !== old && b.subscription.endpoint !== sub.endpoint,
    );
    if (data.browsers.length >= 20)
      return c.json(
        { error: "Turn off alerts on an unused browser first." },
        409,
      );
    data.browsers.push({ id, subscription: sub });
    profile.savePrivate(file, data);
    setCookie(c, cookie, id, {
      httpOnly: true,
      sameSite: "Strict",
      path: "/",
      secure: !!process.env.LOGIOS_ORIGIN?.startsWith("https://"),
      maxAge: 31536000,
    });
    return c.json({ ok: true });
  });
  app.delete("/api/push/web", (c) => {
    forgetBrowser(c);
    return c.json({ ok: true });
  });
  app.post("/api/push/web/test", async (c) => {
    const data = store();
    const browser = data.browsers.find((b) => b.id === getCookie(c, cookie));
    if (!browser)
      return c.json(
        { error: "Enable notifications in this browser first." },
        409,
      );
    const accepted = await deliver(
      browser,
      data.keys,
      "Notifications are connected.",
      "home",
    );
    return c.json({ accepted });
  });
}
