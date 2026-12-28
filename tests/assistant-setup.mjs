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
const widgetCalls = [];
const gateway = createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.url === "/v1/models")
    return res.end(JSON.stringify({ data: [{ id: "gateway" }] }));
  let body = "";
  for await (const chunk of req) body += chunk;
  if (body.includes("Create a compact static widget")) {
    widgetCalls.push(JSON.parse(body));
    const title = body.includes("umbrella")
      ? "Rain gear"
      : body.includes("weekend")
        ? "Packing"
        : "Daily focus";
    return res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: body.includes("simulate failure")
                ? ""
                : `<h1>${title}</h1><p>First item</p>`,
            },
          },
        ],
      }),
    );
  }
  calls.push(JSON.parse(body));
  res.end(
    JSON.stringify({
      choices: [
        {
          message: {
            content:
              calls.length > 1
                ? '["hostinger-inbox"]'
                : '["gmail-inbox","email-summaries-and-drafts","github"]',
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
  // Optionally check a rebuilt dashboard against a previously compiled helper.
  async function dashboard(page) {
    if (!process.env.LOGIOS_TEST_DIST) return;
    await page.route(base + "/", (route) =>
      route.fulfill({ path: "dist/index.html" }),
    );
    await page.route(base + "/assets/**", (route) =>
      route.fulfill({ path: "dist" + new URL(route.request().url()).pathname }),
    );
  }
  await dashboard(page);
  await page.goto(base);
  await page.locator("[data-splash]").waitFor({ state: "detached" });
  await page
    .locator("header button[aria-pressed]")
    .filter({ hasText: "Ask" })
    .click();
  const composer = page.locator("[data-chat-panel] textarea");
  await btn("Set up Logios with AI").waitFor();
  await shot("chat");
  await btn("Set up Logios with AI").click();
  await btn("Set up a morning briefing").waitFor();
  assert.match(
    await page.getByLabel("What should I set up?").inputValue(),
    /inbox.*mail summaries/,
  );
  await shot("suggested");
  await btn("Set up a morning briefing").click();
  const schedule = page.getByRole("dialog");
  assert.equal(
    await schedule.getByPlaceholder("08:00, 17:30").inputValue(),
    "08:00",
  );
  await schedule.getByPlaceholder("08:00, 17:30").fill("07:45");
  await schedule.getByRole("button", { name: "Save schedule" }).click();
  await schedule.getByText("Saved", { exact: true }).waitFor();
  await btn("Back to setup").click();
  await btn("Set up a morning briefing").waitFor({ state: "hidden" });
  assert.deepEqual(
    (await (await api("services")).json()).preferences.schedule.times,
    ["07:45"],
  );
  assert.equal(calls.length, 0);
  await btn("Back").click();
  await btn("Set up Logios with AI").waitFor();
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
  await dialog
    .getByRole("button", { name: "Use an app password instead" })
    .click();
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
  await btn("Continue to GitHub").click();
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
  await page.getByText("AI defaults saved", { exact: true }).waitFor();
  await btn("Finish setup").click();
  await btn("Customize Home").waitFor();
  assert.deepEqual((await (await api("chat/models")).json()).routes, {
    chat: "hermes",
    mail: "hermes",
    vision: "off",
  });
  assert.equal(calls.length, 1);
  await page.goto(base + "/#services");
  await page.locator("#setting-mail > button").click();
  await btn("Set up mail with AI").click();
  assert.match(await goal.inputValue(), /inbox/);
  await goal.fill(
    "Connect Hostinger inboxes sales@example.org, desk@example.org",
  );
  await page.getByLabel(/disabled tools/).check();
  await btn("Create setup plan").click();
  await page.getByText("Your draft setup").waitFor();
  assert.equal(calls.length, 2);
  assert.doesNotMatch(JSON.stringify(calls), /sales@|desk@|never-to-model/);
  await page.getByRole("button", { name: /Review multiple inboxes/ }).click();
  assert.equal(
    await dialog.getByLabel("Provider", { exact: true }).inputValue(),
    "hostinger",
  );
  assert.equal(
    await dialog.getByLabel("Mailbox addresses").inputValue(),
    "sales@example.org\ndesk@example.org",
  );
  await btn("Review inboxes").click();
  await dialog.getByText(/imap.hostinger.com/).waitFor();
  assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  assert.deepEqual(errors, []);
  await page.goto(base);
  await page.locator("[data-splash]").waitFor({ state: "detached" });
  await btn("Create a widget").click();
  const description = page.getByLabel("Describe your widget");
  await description.fill("Make a weekend packing list");
  await page.getByLabel(/Use .* for Home widgets/).check();
  await btn("Create widget").click();
  await btn("Edit Packing").waitFor();
  assert.deepEqual((await (await api("chat/models")).json()).routes, {
    chat: "hermes",
    mail: "hermes",
    vision: "off",
    widgets: "hermes",
  });
  await btn("Edit Packing").click();
  const change = page.getByLabel("Change Packing");
  await change.fill("simulate failure");
  await btn("Save changes").click();
  await page.getByRole("alert").filter({ hasText: "AI defaults" }).waitFor();
  assert.equal(await change.inputValue(), "simulate failure");
  await change.fill("Add an umbrella");
  await btn("Save changes").click();
  await btn("Edit Rain gear").waitFor();
  assert.match(
    JSON.stringify(widgetCalls.at(-1)),
    /Existing content: <h1>Packing/,
  );
  await btn("Create a widget").click();
  await description.fill("Make a focus note");
  await btn("Create widget").click();
  await btn("Edit Daily focus").waitFor();
  await btn("Customize Home").click();
  const board = async () => (await (await api("widgets")).json()).home;
  const [rain, focus] = await board();
  await page.getByLabel("Size of Rain gear").selectOption("small");
  await page.locator('img[alt="Rain gear"][src*="family=small"]').waitFor();
  await shot("widgets");
  await btn("Edit Rain gear").dragTo(btn("Edit Daily focus"));
  await btn("Move Rain gear earlier").waitFor();
  await page.waitForFunction(
    () =>
      !document.querySelector('[aria-label="Move Rain gear earlier"]').disabled,
  );
  assert.deepEqual(await board(), [focus, { ...rain, size: "small" }]);
  await btn("Move Rain gear earlier").click();
  await page.waitForFunction(
    () =>
      !document.querySelector('[aria-label="Move Rain gear later"]').disabled,
  );
  await btn("Remove Rain gear from Home").click();
  await btn("Restore Rain gear").click();
  await btn("Edit Rain gear").waitFor();
  assert.equal((await board())[1].id, rain.id);
  await btn("Done").click();
  await page.reload();
  await btn("Edit Daily focus").waitFor();
  assert.equal(widgetCalls.length, 4);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/snapshot*", async (route) => {
    const response = await route.fetch();
    const snapshot = await response.json();
    snapshot.overview.mailDesk = true;
    snapshot.overview.services.push({ id: "mail", name: "Mail", status: "up" });
    await route.fulfill({ json: snapshot });
  });
  await page.route("**/api/mail/workspace?*", (route) =>
    route.fulfill({
      json: {
        boxes: [
          {
            id: "demo",
            label: "Demo",
            user: "fixture@example.org",
            online: true,
            sending: true,
          },
        ],
        rows: [],
        drafts: [],
        sent: [],
        route: "hermes",
        mac: true,
      },
    }),
  );
  await page.reload();
  await btn("Compose email").waitFor();
  await shot("home");
  await btn("Customize Home").click();
  await btn("Hide Limits").click();
  await btn("Move Shortcuts up").click();
  await shot("arrange");
  await btn("Done").click();
  await page.reload();
  await btn("Compose email").waitFor();
  assert.equal(await page.getByRole("heading", { name: "Limits" }).count(), 0);
  const headings = await page.getByRole("heading").allTextContents();
  assert(headings.indexOf("Shortcuts") < headings.indexOf("Machines"));
  await btn("Compose email").click();
  await page.getByPlaceholder("Subject").waitFor();
  await page.keyboard.press("Escape");
  await btn("Logios, home").click();
  await btn("Review saved drafts").click();
  await page.getByPlaceholder("Search drafts").waitFor();
  await btn("Logios, home").click();
  await page.getByText("Inbox automation", { exact: true }).click();
  await page.getByRole("dialog", { name: "Inbox automation" }).waitFor();
  assert.equal(await page.getByLabel("AI inbox").inputValue(), "demo");
  const mac = await browser.newPage({
    userAgent: "LogiosServer/1 LogiosSettings/1",
    viewport: { width: 1100, height: 840 },
  });
  mac.setDefaultTimeout(7500);
  mac.on("pageerror", (e) => errors.push(e.message));
  await dashboard(mac);
  assert.ok(
    (await mac.request.post(base + "/api/login", { data: { key } })).ok(),
  );
  await mac.addInitScript(() => {
    window.logiosHomeCards = {
      Side: {
        order: [
          "Shortcuts",
          "Machines",
          "Monitoring",
          "Limits",
          "Usage",
          "Inbox",
        ],
        hidden: ["Limits"],
      },
    };
    window.prompt = (name, value) => {
      if (name === "Logios Home cards") window.savedCards = JSON.parse(value);
      return "ok";
    };
  });
  await mac.goto(base + "/#services/widgets");
  const widgetForm = mac.locator("#setting-widgets");
  const ask = widgetForm.getByLabel("Describe your widget");
  await ask.fill("Make a weekend packing list");
  await ask.press("Enter");
  await widgetForm.getByRole("button", { name: "Edit Packing" }).waitFor();
  assert.equal(await widgetForm.locator("textarea").count(), 1);
  await widgetForm.getByLabel("Remove Packing from Home").click();
  await widgetForm.getByLabel("Restore Packing").waitFor();
  await mac.screenshot({
    path: "build/assistant-mac-settings.png",
    animations: "disabled",
  });
  await mac.goto(base);
  await mac.getByRole("button", { name: "Customize Home" }).click();
  await mac.getByRole("button", { name: "Show Limits" }).click();
  assert.deepEqual(await mac.evaluate(() => window.savedCards), {
    column: "Side",
    layout: {
      order: [
        "Shortcuts",
        "Machines",
        "Monitoring",
        "Limits",
        "Usage",
        "Inbox",
      ],
      hidden: [],
    },
  });
  await mac.close();
  assert.deepEqual(errors, []);
  console.log(
    "Personalized setup, real briefing schedule, Mac settings, widget generation, failed run, edit, resize, reorder, restore, dashboard cards and mail shortcuts passed.",
  );
  console.log(
    "Server chat to setup, private Gmail and GitHub prefill, explicit mail consent and re-entry passed.",
  );
} finally {
  child.kill();
  gateway.close();
  await browser.close();
}
