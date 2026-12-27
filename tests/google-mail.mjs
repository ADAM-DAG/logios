// The Rust test binary redirects every Google endpoint to this loopback fixture.
// Never navigate the browser to the OAuth provider or read real client files.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";
import { fixtureBoard } from "./fixtures/rust-board.mjs";

const user = "sample@gmail.com";
const installed = {
  client_id: "sample-123.apps.googleusercontent.com",
  client_secret: "fixture-secret",
  token_uri: "https://invalid.example/",
};
let challenge,
  scope,
  raw = "",
  revoked = false,
  trashes = 0,
  refreshes = 0;
const provider = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const path = req.url.split("?")[0];
  const reply = (obj) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(obj));
  };
  const form = new URLSearchParams(body);
  if (path === "/google/https://oauth2.googleapis.com/token") {
    assert.equal(form.get("client_secret"), installed.client_secret);
    if (form.get("grant_type") === "refresh_token") {
      assert.equal(form.get("refresh_token"), "fixture-refresh");
      refreshes++;
      return reply({ access_token: "fixture-access", expires_in: 3600 });
    }
    const verifier = form.get("code_verifier");
    assert.match(verifier, /^[A-Za-z0-9._~-]{43,128}$/);
    assert.equal(
      createHash("sha256").update(verifier).digest("base64url"),
      challenge,
    );
    return reply({
      access_token: "fixture-access",
      refresh_token: "fixture-refresh",
      scope,
      expires_in: 3600,
    });
  }
  if (path.endsWith("/revoke")) {
    revoked = form.get("token") === "fixture-refresh";
    return reply({});
  }
  assert.equal(req.headers.authorization, "Bearer fixture-access");
  if (path.endsWith("/profile")) return reply({ emailAddress: user });
  if (path.endsWith("/messages")) {
    const query=new URL(req.url,"http://fixture").searchParams;
    if (query.get("includeSpamTrash")==="true") {
      assert(!query.has("labelIds"));
      if (query.get("q")==='"Ancient"') return reply({messages:[{id:"old1"}]});
      if (query.get("pageToken")==="next-token") return reply({messages:[{id:"old1"}]});
      return reply({messages:Array.from({length:32},(_,i)=>({id:"old"+(i+2)})),nextPageToken:"next-token"});
    }
    return reply({ messages: [{ id: "abc123" }] });
  }
  if (/messages\/old\d+$/.test(path)) {
    const id=path.split("/").at(-1);
    return reply({id,threadId:"xyz",internalDate:"1760000000000",labelIds:[],snippet:id,
      payload:{headers:[{name:"Subject",value:id==="old1"?"Ancient":"Archive"}]}});
  }
  if (path.endsWith("/messages/abc123"))
    return reply({
      id: "abc123",
      internalDate: "1760000000000",
      labelIds: ["INBOX", "UNREAD"],
      payload: {
        headers: [
          { name: "Subject", value: "Hi" },
          { name: "From", value: "Alice <a@example.org>" },
          { name: "To", value: user },
        ],
        parts: [
          {
            mimeType: "text/plain",
            body: { data: Buffer.from("Hello").toString("base64url") },
          },
          {
            filename: "test.txt",
            mimeType: "text/plain",
            body: { size: 2, attachmentId: "item1" },
          },
        ],
      },
    });
  if (path.endsWith("/attachments/item1"))
    return reply({ data: Buffer.from("OK").toString("base64url") });
  if (path.endsWith("/messages/send")) {
    assert.equal(req.method, "POST");
    raw = Buffer.from(JSON.parse(body).raw, "base64url").toString();
    return reply({ id: "abc456" });
  }
  if (path.endsWith("/abc123/trash")) {
    assert.equal(req.method, "POST");
    trashes++;
    return reply({ id: "abc123" });
  }
  assert.fail("Unexpected fixture request");
}).listen(0, "127.0.0.1");
await once(provider, "listening");
const port = createServer().listen(0, "127.0.0.1");
await once(port, "listening");
const home = mkdtempSync(join(tmpdir(), "logios-google-"));
const env = {
  PATH: process.env.PATH,
  LOGIOS_HOME: home,
  PORT: String(port.address().port),
  LOGIOS_PLAN_PORT: String(port.address().port),
  LOGIOS_TEST_FIXTURES: String(provider.address().port),
};
await new Promise((r) => port.close(r));
const base = "http://127.0.0.1:" + env.PORT + "/api/";
const run = (...args) =>
  execFileSync(
    process.env.LOGIOS_RUST_BINARY || "backend/target/release/logios",
    args,
    { env, encoding: "utf8" },
  ).trim();
const { publicKey, privateKey } = generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
});
const macMailKey = publicKey
  .export({ type: "spki", format: "der" })
  .toString("base64");
let child;
const browser = await chromium.launch(
  process.platform === "darwin" ? { channel: "chrome" } : {},
);
try {
  const page = await browser.newPage({
    viewport: { width: 1150, height: 910 },
  });
  page.setDefaultTimeout(7500);
  const post = (path, data) => page.request.post(base + path, { data });
  const get = async (path) => (await page.request.get(base + path)).json();
  const start = async () => {
    child = fixtureBoard(env);
    for (let i = 0; i < 80; i++) {
      if (await fetch(base + "health").catch(() => false)) break;
      await delay(80);
    }
    assert.ok(
      (await post("login", { ticket: run("ticket"), macMailKey })).ok(),
    );
  };
  await start();
  assert.equal((await fetch(base + "mail/google/status")).status, 401);
  await page.goto(new URL("/", base) + "#ticket=" + run("ticket") + "&setup");
  const mail = page.locator("#setting-mail");
  const button = (name) => mail.getByRole("button", { name, exact: true });
  await mail.locator(":scope > button").click();
  await button("Connect Gmail with Google").click();
  await mail.getByLabel("Google Desktop client JSON").setInputFiles({
    name: "installed.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ installed })),
  });
  await mail.getByRole("checkbox", { name: /Allow sending/ }).check();
  await button("Continue to Google").waitFor();
  if (process.env.LOGIOS_GOOGLE_UI) {
    await mail.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.mouse.move(1, 1);
    await page.waitForTimeout(300);
    await page.screenshot({
      path: join(process.env.LOGIOS_GOOGLE_UI, "gmail.png"),
    });
  }
  await button("Continue to Google").click();
  const callback = (href, access) => {
    const u = new URL(href);
    assert.equal(u.origin, "https://accounts.google.com");
    assert(!href.includes(installed.client_secret));
    const q = u.searchParams;
    scope = q.get("scope");
    assert.equal(scope, "https://www.googleapis.com/auth/gmail." + access);
    assert.equal(q.get("code_challenge_method"), "S256");
    challenge = q.get("code_challenge");
    const redirect = q.get("redirect_uri");
    assert.equal(redirect, new URL("/gmail/callback", base).href);
    return redirect + "?state=" + q.get("state") + "&code=test";
  };
  const url = callback(
    await mail
      .getByRole("link", { name: /Sign in with Google/ })
      .getAttribute("href"),
    "modify",
  );
  assert.equal((await fetch(url.replace("state=", "state=wrong"))).status, 400);
  assert.match(await (await fetch(url)).text(), /Gmail connected/);
  assert(!(await fetch(url)).ok);
  await button("Edit " + user).waitFor();
  assert.doesNotMatch(
    readFileSync(join(home, "settings.json"), "utf8"),
    /fixture-(refresh|access|secret)/,
  );
  await page.goto("about:blank");
  child.kill();
  await once(child, "exit");
  await start();
  const ws = await get("mail/workspace");
  assert.doesNotMatch(JSON.stringify(ws), /fixture-(refresh|access|secret)/);
  assert(refreshes > 0);
  const box = ws.boxes[0],
    row = ws.rows[0];
  assert(box.gmail && box.sending && !box.aiAllowed);
  assert.equal(row.body, "Hello");
  const history=async args=>(await post("mail/search",{account:box.id,folder:"all",...args})).json();
  const first=await history({});
  assert.equal(first.rows.length,32);
  assert.equal(first.cursors[box.id].token,"next-token");
  const older=await history({cursors:first.cursors});
  assert.equal(older.rows[0].subject,"Ancient");
  assert.deepEqual(older.cursors,{});
  assert.equal((await history({term:"Ancient"})).rows[0].gmailId,"old1");
  const policy=await get("chat/access");
  const locked=policy.entries.find(e=>e.key==="account-"+box.id);
  assert(locked.locked && locked.mode==="block");
  assert(!(await page.request.put(base+"chat/access",{data:{key:locked.key,mode:"allow",revision:policy.revision}})).ok());
  const file = await page.request.get(
    base +
      "mail/content/" +
      box.id +
      "/" +
      row.id +
      "?gmailId=abc123&file=0&name=test.txt",
  );
  assert.equal(await file.text(), "OK");
  const data = {
    account: box.id,
    to: "a@example.org",
    bcc: "b@example.org",
    subject: "Review",
    text: "A note",
  };
  const compose = async () =>
    (await (await post("mail/compose", data)).json()).draft;
  const draft = await compose();
  assert.equal(
    (
      await post("mail/assistant", { action: "enable", account: box.id })
    ).status(),
    403,
  );
  assert.equal(
    (
      await post("mail/drafts/" + draft.id + "/write", { current: "content" })
    ).status(),
    403,
  );
  const submit = async (v) => {
    const payload = JSON.stringify({ ...v, at: Date.now() });
    return post("mail/approve", {
      payload,
      signature: sign("sha256", Buffer.from(payload), privateKey).toString(
        "base64",
      ),
    });
  };
  assert.equal(
    (await post("mail/approve", { action: "send", id: draft.id })).status(),
    403,
  );
  assert.equal(raw, "");
  assert.ok((await submit({ ...draft, action: "send" })).ok());
  assert.match(raw, /Bcc: b@example.org/i);
  const trash = { ...row, to: row.address, action: "trash" };
  assert.equal((await submit({ ...trash, subject: "Wrong" })).status(), 409);
  assert.ok((await submit(trash)).ok());
  const reconnect = async () =>
    callback(
      (
        await (
          await post("mail/google/start", { updateId: box.id, write: false })
        ).json()
      ).url,
      "readonly",
    );
  const cancelled = await reconnect();
  await post("mail/google/cancel", {
    state: new URL(cancelled).searchParams.get("state"),
  });
  assert(!(await fetch(cancelled)).ok);
  assert.match(
    await (await fetch(await reconnect())).text(),
    /Gmail connected/,
  );
  assert.equal((await get("mail/workspace")).boxes[0].sending, false);
  assert(!(await submit(trash)).ok());
  assert.equal(trashes, 1);
  assert(!(await submit({ ...(await compose()), action: "send" })).ok());
  assert((await page.request.delete(base + "mailboxes/" + box.id)).ok());
  assert(revoked);
  assert.equal((await get("mail/workspace")).boxes.length, 0);
  console.log(
    "Google fixture passed. Browser setup, PKCE, refresh, attachments, approval, read-only, AI restrictions and revocation.",
  );
} finally {
  child?.kill();
  provider.close();
  await browser.close();
}
