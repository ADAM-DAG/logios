// Exercise a private Linux-style dashboard and a Hermes fixture. No live mail or provider.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const calls = [];
const gateway = createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.url === "/v1/models")
    return res.end(JSON.stringify({ data: [{ id: "gateway" }] }));
  let body = "";
  for await (const chunk of req) body += chunk;
  calls.push(JSON.parse(body));
  res.end(
    JSON.stringify({
      choices: [
        {
          message: {
            content: calls.length > 1 ? '["hostinger-inbox"]' : '["gmail-inbox","email-summaries-and-drafts","github"]',
          },
        },
      ],
    }),
  );
}).listen(0, "127.0.0.1");
await once(gateway, "listening");
const port = createServer().listen(0, "127.0.0.1");
await once(port, "listening");
const binary =
  process.env.LOGIOS_RUST_BINARY || "backend/target/release/logios";
const home = mkdtempSync(join(tmpdir(), "logios-assist-"));
const env = {
  PATH: process.env.PATH,
  LOGIOS_HOME: home,
  PORT: String(port.address().port),
  LOGIOS_PLAN_PORT: String(port.address().port),
};
const base = "http://127.0.0.1:" + env.PORT;
await new Promise((r) => port.close(r));
writeFileSync(
  join(home, "settings.json"),
  JSON.stringify({
    ready: true,
    plugins: {
      hermes: {
        url: "http://127.0.0.1:" + gateway.address().port,
        secret: "fixture-secret",
      },
    },
    routes: { chat: "hermes", mail: "off", vision: "off" },
    drafts: { test: { text: "confidential mail" } },
    status: {},
  }),
  { mode: 0o600 },
);
const browser = await chromium.launch(
  process.platform === "darwin" ? { channel: "chrome" } : {},
);
const child = spawn(binary, ["serve"], { env, stdio: "inherit" });
try {
  for (let n = 0; n < 80; n++) {
    if (await fetch(base + "/api/health").catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 80));
  }
  const page = await browser.newPage({
    viewport: { width: 1250, height: 850 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(7500);
  const api = (path) => page.request.get(base + "/api/" + path);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const shot = async (name) => {
    await page.waitForTimeout(380);
    await page.screenshot({
      path: "build/assistant-" + name + ".png",
      animations: "disabled",
    });
  };
  const key = execFileSync(binary, ["key"], { env, encoding: "utf8" }).trim();
  assert.equal(
    (
      await page.request.post(base + "/api/models/setup", {
        data: { goal: "mail", id: "hermes" },
      })
    ).status(),
    401,
  );
  assert.ok(
    (await page.request.post(base + "/api/login", { data: { key } })).ok(),
  );
  await page.goto(base);
  await page.locator("[data-splash]").waitFor({ state: "detached" });
  await page
    .locator("header button[aria-pressed]")
    .filter({ hasText: "Ask" })
    .click();
  const composer = page.locator("[data-chat-panel] textarea");
  await btn("Set up Logios with AI").waitFor();
  await shot("chat");
  await composer.fill(
    "Set up reader@gmail.com for summaries and GitHub demo/project",
  );
  await btn("Use this for setup").click();
  const goal = page.getByLabel("What should I set up?");
  assert.match(await goal.inputValue(), /reader@gmail/);
  assert.equal(await page.getByLabel("Setup model").inputValue(), "hermes");
  await page.getByLabel(/disabled tools/).check();
  await shot("goal");
  await btn("Create setup plan").click();
  await page.getByText("Your draft setup").waitFor();
  assert.equal(calls.length, 1);
  assert.doesNotMatch(
    JSON.stringify(calls),
    /reader@|demo\/project|fixture-secret|confidential mail|127\.0\.0\.1/,
  );
  await shot("plan");
  await page.getByRole("button", { name: /^Mail Gmail/ }).click();
  await page.waitForTimeout(300);
  assert.deepEqual(errors, []);
  const dialog = page.getByRole("dialog");
  assert.equal(
    await dialog.getByLabel("Mail provider").inputValue(),
    "imap.gmail.com",
  );
  await dialog.getByRole("button",{name:"Use an app password instead"}).click();
  assert.equal(
    await dialog.getByLabel("Username").inputValue(),
    "reader@gmail.com",
  );
  assert.equal(await dialog.getByLabel(/Set up outgoing/).isChecked(), false);
  await shot("inbox");
  await dialog.getByLabel("App password").fill("never-to-model");
  let saved;
  await page.route("**/api/services/mail", (route) => {
    saved = route.request().postDataJSON();
    return route.fulfill({ json: { ok: true } });
  });
  await dialog.getByRole("button", { name: "Test and save" }).click();
  await dialog.getByText("Inbox connected.").waitFor();
  assert.equal(saved.host, "imap.gmail.com");
  assert.equal(saved.createOnly, true);
  assert.equal(saved.smtpHost, undefined);
  await btn("Back to plan").click();
  await page.getByRole("button", { name: /^GitHub demo/ }).click();
  assert.equal(
    await dialog.getByLabel("GitHub repository").inputValue(),
    "demo/project",
  );
  await btn("Back to plan").click();
  const mail = page.getByRole("checkbox", {
    name: /Mail summaries and drafts/,
  });
  assert.equal(await mail.isChecked(), false);
  assert.equal((await (await api("chat/models")).json()).routes.mail, "off");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("phone");
  assert(
    await page.evaluate(
      () =>
        document.querySelector("main[aria-label='Logios setup']").scrollWidth <=
        innerWidth,
    ),
  );
  await mail.check();
  await btn("Save AI defaults").click();
  await page.getByText("Your services", { exact: true }).waitFor();
  assert.deepEqual((await (await api("chat/models")).json()).routes, {
    chat: "hermes",
    mail: "hermes",
    vision: "off",
  });
  assert.equal(calls.length, 1);
  await page.locator("#setting-mail > button").click();
  await btn("Set up mail with AI").click();
  assert.match(await goal.inputValue(), /inbox/);
  await goal.fill("Connect Hostinger inboxes sales@example.org, desk@example.org");
  await page.getByLabel(/disabled tools/).check();
  await btn("Create setup plan").click();
  await page.getByText("Your draft setup").waitFor();
  assert.equal(calls.length,2);
  assert.doesNotMatch(JSON.stringify(calls),/sales@|desk@|never-to-model/);
  await page.getByRole("button",{name:/Review multiple inboxes/}).click();
  assert.equal(await dialog.getByLabel("Provider",{exact:true}).inputValue(),"hostinger");
  assert.equal(await dialog.getByLabel("Mailbox addresses").inputValue(),"sales@example.org\ndesk@example.org");
  await btn("Review inboxes").click();
  await dialog.getByText(/imap.hostinger.com/).waitFor();
  assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.deepEqual(errors, []);
  console.log(
    "Server chat to setup, private Gmail and GitHub prefill, explicit mail consent and re-entry passed.",
  );
} finally {
  child.kill();
  gateway.close();
  await browser.close();
}
