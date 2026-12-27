import { fixtureBoard } from "./rust-board.mjs";
import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { execFileSync } from "node:child_process";
import { randomUUID, generateKeyPairSync, createHash, sign, X509Certificate } from "node:crypto";
import { simpleParser } from "mailparser";
import assert from "node:assert/strict";

export async function nativeMail(t, { dir, cert, ports, commands, deliveries }) {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const PORT = String(socket.address().port);
  const env = {
    PATH: process.env.PATH, PORT, LOGIOS_HOME: dir,
    LOGIOS_TEST_FIXTURES: PORT,
    LOGIOS_TEST_CERT: new X509Certificate(cert).raw.toString("base64"),
    LOGIOS_TEST_IMAP: String(ports.get(993)),
    LOGIOS_TEST_SMTP: String(ports.get(465)),
  };
  await new Promise((resolve) => socket.close(resolve));
  const child = fixtureBoard(env);
  t.after(() => child.kill());
  const base = "http://127.0.0.1:" + PORT + "/api/";
  for (let i = 0; i < 80; i++) {
    if (await fetch(base + "health").catch(() => false)) break;
    await delay(50);
  }
  const run = (...args) => execFileSync(process.env.LOGIOS_RUST_BINARY, args, { env, encoding: "utf8" }).trim();
  const authorization = "Bearer " + run("key");
  const call = (path, data, method) => fetch(base + path, {
    method: method || (data ? "POST" : "GET"),
    headers: { authorization },
    body: data ? JSON.stringify(data) : undefined,
  });
  const host = "127.0.0.1";
  for (const user of ["a@example.org", "b@example.org"]) {
    const response = await call("services/mail", {
      host, smtpHost: host, user, secret: randomUUID(),
    }, "PUT");
    assert.equal(response.status, 200, "Connect both TLS services");
  }
  const snapshot = async () => (await (await call("snapshot")).json()).mails;
  const rows = await snapshot();
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].id, rows[1].id);
  assert.match(rows[0].body, /Hello inbox/);
  assert.equal(rows[1].body.trim(), "Tea & coffee");
  assert.equal(rows[0].address, "alex@example.org");
  assert.equal(commands.filter((cmd) => cmd === "AUTH").length, 2);
  assert(!commands.includes("MAIL") && !commands.includes("STORE"));
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const key = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const { id: device } = await (await call("mail/device", { key })).json();
  const { draft } = await (await call("mail/" + rows[0].id + "/draft", { body: "First draft" })).json();
  const body = "Confirmed, thank you. Café at noon.";
  const signedAt = Date.now();
  const bytes = ["logios-draft-v1", "send", draft.id, draft.base,
    createHash("sha256").update(body).digest("hex"), signedAt].join("\n");
  const input = {
    device, action: "send", base: draft.base, signedAt, body,
    signature: sign("sha256", Buffer.from(bytes), privateKey).toString("base64"),
  };
  const submit = async () => (await call("mail/drafts/" + draft.id, input)).status;
  assert.equal(await submit(), 403);
  run("trust", device);
  assert.deepEqual((await Promise.all([submit(), submit()])).sort(), [200, 403]);
  assert.equal(await submit(), 403);
  assert.equal(deliveries.length, 1);
  const message = await simpleParser(deliveries[0]);
  assert.equal(message.from.value[0].address, "a@example.org");
  assert.equal(message.to.value[0].address, "alex@example.org");
  assert.equal(message.subject, "Re: Test");
  assert.equal(message.inReplyTo, "<original@example.org>");
  assert.equal(message.references, "<original@example.org>");
  assert.equal(message.text.trim(), body);
  assert.equal((await snapshot()).length, 1);
  assert.equal((await call("mailboxes/" + rows[1].account, null, "DELETE")).status, 200);
  assert.equal((await snapshot()).length, 0);
}
