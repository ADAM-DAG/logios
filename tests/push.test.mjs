import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { generateKeyPairSync, randomBytes, verify } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http2 from "node:http2";

test("push alerts, widget refreshes and live replies use separate Apple topics", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "logios-push-"));
  process.env.LOGIOS_HOME = root;
  const requests = [];
  t.mock.method(http2, "connect", (host) => {
    const client = new EventEmitter();
    client.setTimeout = client.destroy = () => {};
    client.request = (headers) => {
      const req = new EventEmitter();
      req.end = (body) => {
        requests.push({
          host,
          authorization: headers.authorization,
          topic: headers["apns-topic"],
          payload: JSON.parse(body),
        });
        req.emit("response", { ":status": 200 });
      };
      return req;
    };
    return client;
  });
  const { privateKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  writeFileSync(
    join(root, "apns.p8"),
    privateKey.export({ type: "pkcs8", format: "pem" }),
    { mode: 0o600 },
  );
  const { state, save } = await import("../server/state.mjs");
  save("owner", randomBytes(32).toString("hex"));
  save("apns.json", {
    team: "test",
    keyId: "test",
    bundle: "org.example.logios",
  });
  const { broadcast, pushWidgets, activity, registerPush } = await import(
    "../server/push.mjs"
  );
  for (const path of ["/api/push/register", "/api/push/widgets/register"]) {
    await registerPush({
      req: {
        path,
        json: async () => ({
          token: randomBytes(32).toString("hex"),
          env: "sandbox",
        }),
      },
      json: (o) => assert(o.ok),
    });
  }
  assert.equal(await broadcast("New message", "mail"), 1);
  await pushWidgets();
  await activity(state.devices[0], {
    done: true,
    failed: false,
    text: "Finished",
  });
  assert.deepEqual(
    requests.map((r) => r.topic),
    [
      "org.example.logios",
      "org.example.logios.push-type.widgets",
      "org.example.logios.push-type.liveactivity",
    ],
  );
  assert(
    requests.every((r) => r.host === "https://api.sandbox.push.apple.com"),
  );
  assert.equal(requests[0].payload.route, "mail");
  const authorization = requests[0].authorization;
  assert.ok(requests.every((r) => r.authorization === authorization));
  assert.ok(authorization.startsWith("bearer "));
  const [header, claims, signature] = authorization.slice(7).split(".");
  assert.ok(
    verify(
      "sha256",
      Buffer.from(header + "." + claims),
      { key: privateKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url"),
    ),
  );
  state.devices[0].env = "production";
  assert.equal(await broadcast("Test"), 1);
  assert.equal(requests[3].host, "https://api.push.apple.com");
  assert.equal(requests[1].payload.aps["content-changed"], true);
  assert.equal(requests[2].payload.aps.event, "end");
  assert.equal(requests[2].payload.aps["content-state"].preview, "");
  assert(!JSON.stringify(requests).includes("Finished"));
  save("owner", randomBytes(32).toString("hex"));
  assert.equal(await broadcast("After key rotation"), 0);
  await pushWidgets();
  await activity(state.devices[0], { done: true });
  assert.equal(requests.length, 4);
});
