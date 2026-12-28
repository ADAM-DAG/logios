import { createServer } from "node:http";
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

let chatWorks = false;
const model = createServer(async (req, res) => {
  if (req.url === "/v1/chat/completions") {
    let body = "";
    for await (const chunk of req) body += chunk;
    res.setHeader("Content-Type", "application/json");
    return res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: body.includes("Create a compact static widget")
                ? "<h1>Daily focus</h1><p>Finish the first draft</p>"
                : chatWorks ? "LOGIOS" : "Provider not signed in",
            },
          },
        ],
      }),
    );
  }
  if (req.url === "/api/tags") {
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ models: [{ name: "test-vision" }] }));
  }
  if (req.url === "/api/chat") {
    res.setHeader("Content-Type", "application/x-ndjson");
    res.write(
      JSON.stringify({ message: { content: "Received the photo" } }) + "\n",
    );
    const timer = setTimeout(
      () => res.end(JSON.stringify({ done: true })),
      15000,
    );
    res.on("close", () => clearTimeout(timer));
    return;
  }
  res.writeHead(404);
  res.end();
});
const root = mkdtempSync(join(tmpdir(), "logios-onboard-"));
const docker = process.argv.includes("--docker");
const core = process.argv.includes("--core");
const stop = process.argv.includes("--stop");
if (stop && (!docker || core))
  throw Error("Use --stop only with --docker in an isolated project");
if (core && !docker)
  throw Error("Use --core with --docker in an isolated project");
const env = {
  ...process.env,
  LOGIOS_SETUP_PORT: "19586",
  LOGIOS_NO_BROWSER: "1",
};
delete env.SSH_CONNECTION;
if (!docker)
  Object.assign(env, {
    LOGIOS_CONFIG: root,
    LOGIOS_HOME: join(root, "preview"),
    LOGIOS_PORT: "19587",
  });
else if (!env.LOGIOS_CONFIG || !env.LOGIOS_PROJECT)
  throw Error("Supply isolated project and config");
const server = spawn("python3", ["logios.py"], {
  env,
  stdio: ["ignore", "pipe", "inherit"],
});
const output = createInterface({ input: server.stdout });
const firstLine = once(output, "line");
const browser = await chromium.launch(
  process.platform === "darwin" ? { channel: "chrome" } : {},
);
try {
  const [line] = await firstLine;
  const url = line.split(" ").pop();
  const base = new URL(url).origin;
  assert.equal(
    (await fetch(base + "/install", { method: "POST" })).status,
    403,
  );
  const context = await browser.newContext({
    viewport: { width: 1250, height: 875 },
  });
  const page = await context.newPage();
  await page.goto(url);
  await page.locator("#choose").waitFor();
  assert.ok(await page.locator("#install").isVisible());
  assert.equal(
    await page.locator("#local").getAttribute("aria-pressed"),
    "true",
  );
  assert.ok(await page.locator("#handoff").isHidden());
  if (!docker) {
    await page.getByRole("heading", { name: "Welcome to Logios" }).waitFor();
    await page.waitForFunction(
      () => !document.body.classList.contains("introducing"),
    );
    assert.ok(await page.locator("#welcome-mark").isVisible());
    mkdirSync("build", { recursive: true });
    await page.screenshot({
      path: "build/welcome.png",
      animations: "disabled",
    });
    await page.setViewportSize({ width: 320, height: 740 });
    await page.screenshot({
      path: "build/welcome-phone.png",
      animations: "disabled",
      fullPage: true,
    });
    assert.ok(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
    );
    await page.setViewportSize({ width: 1250, height: 875 });
    await page.locator("#agent").click();
    assert.ok(await page.locator("#copy").isEnabled());
    assert.ok(await page.locator("#sshRow").isHidden());
    const brief = await page.locator("#snippet").textContent();
    for (const phrase of [
      "one question at a time",
      "where to host",
      "install, connect",
      "Hermes",
      "approval",
      "secrets",
      "Verify each feature",
    ])
      assert.ok(brief.includes(phrase));
    assert.ok(!brief.includes(new URL(url).hash.slice(1)));
    await page.screenshot({
      path: "build/agent-guide.png",
      animations: "disabled",
    });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: base,
    });
    await page.locator("#copy").click();
    await page.getByText("Copied", { exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      brief,
    );
    await page.locator("#local").click();
  }
  await page.locator("#choose").waitFor();
  await page
    .getByText("Logios · Created by ADAM DAG", { exact: true })
    .waitFor();
  assert.equal(new URL(page.url()).hash, "");
  if (stop) {
    page.on("dialog", (dialog) => dialog.accept());
    await page.locator("#stop").click();
    await page
      .getByText("Logios is stopped", { exact: true })
      .waitFor({ timeout: 180000 });
    console.log("Installer stopped the selected stack");
  } else {
    mkdirSync("build", { recursive: true });
    await page.screenshot({
      path: "build/first.png",
      animations: "disabled",
      fullPage: true,
    });
    const rendered = await page
      .locator("#choose svg")
      .first()
      .evaluate((svg) => svg.getBBox().width);
    assert.ok(rendered > 0, "Installer icons should render");
    if (!docker) {
      // Exercise Docker choices without starting Docker or changing the host.
      await page.route("**/checks", async (route) => {
        const data = await (await route.fetch()).json();
        await route.fulfill({
          json: {
            ...data,
            localDocker: true,
            remoteDocker: false,
            docker: "28",
            compose: "2",
            cpus: 8,
            memoryGiB: 16,
          },
        });
      });
      await page.locator("#refresh").click();
      await page.locator("[value=docker]:enabled").waitFor();
      await page.locator("[value=docker]").check();
      assert.equal(await page.locator("#options input:checked").count(), 0);
      assert.ok(await page.locator("#starterRow").isHidden());
      await page.locator("#options [value=ai]").check();
      assert.ok(!(await page.locator("#starter").isChecked()));
      await page.locator("#starter").check();
      await page.locator("#options [value=hermes]").check();
      assert.equal(
        await page.locator("#provider").inputValue(),
        "nous",
      );
      assert.ok(await page.locator("#starterRow").isHidden());
      assert.ok(!(await page.locator("#starter").isChecked()));
      assert.ok(!(await page.locator("#options [value=ai]").isChecked()));
      await page.locator("#provider").focus();
      await page.locator("#provider").selectOption("nous-chatgpt");
      assert.match(await page.locator("#summary").innerText(), /ChatGPT subscription via Nous Portal/);
      assert.equal(await page.locator("#planSharing a").getAttribute("href"),
        "https://portal.nousresearch.com/account-settings?link_highlight=openai");
      assert.ok(await page.locator("#planSharing").isVisible());
      await page.waitForFunction(() => document.getElementById("planSharing").getBoundingClientRect().bottom <= document.querySelector("#choose footer").getBoundingClientRect().top);
      await page.screenshot({path: "build/nous-sharing33.png", animations: "disabled"});
      await page.locator("#provider").selectOption("custom");
      assert.ok(await page.locator("#planSharing").isHidden());
      assert.match(
        await page.locator("#summary").innerText(),
        /Custom API endpoint/,
      );
      await page.screenshot({
        path: "build/hermes-provider.png",
        animations: "disabled",
      });
      await page.locator("#options [value=ai]").check();
      assert.ok(await page.locator("#providerRow").isHidden());
      await page.locator("#starter").check();
      await page.screenshot({
        path: "build/services.png",
        animations: "disabled",
      });
    }
    if (await page.locator("#options").isVisible()) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({
        path: "build/first-phone.png",
        fullPage: true,
        animations: "disabled",
      });
      await page.setViewportSize({ width: 1250, height: 875 });
      if (!docker) {
        assert.equal(await page.locator("#appChoices input").count(), 5);
        assert.equal(await page.locator("#appChoices :checked").count(), 0);
        await page.locator("#appChoices [value=gitea]").check();
        await page.locator("#options input[value=ai]").uncheck();
        await page.locator("#refresh").click();
        await page.waitForSelector("#refresh:enabled");
        assert.equal(await page.locator("#starterRow").isVisible(), false);
        assert.equal(
          await page.locator("#appCount").textContent(),
          "1 selected",
        );
        await page.locator("#options input[value=ai]").check();
        assert.equal(
          await page.locator("#options input[value=automation]").isChecked(),
          false,
        );
        await page.locator("#options input[value=automation]").check();
        await page.locator("#advanced summary").click();
        await page
          .locator("#automationPort")
          .fill(await page.locator("#boardPort").inputValue());
        await page.locator("#install").click();
        assert.equal(await page.locator("#automationPort:invalid").count(), 1);
        await page.locator("#automationPort").fill("19589");
        await page
          .locator("#appsPort")
          .fill(await page.locator("#boardPort").inputValue());
        await page.locator("#install").click();
        assert.equal(await page.locator("#appsPort:invalid").count(), 1);
        await page.locator("#appsPort").fill("29587");
        await page.locator("#appChoices [value=gitea]").uncheck();
        await page.locator("#advanced summary").click();
      }
    }
    if (!docker) {
      await page.unroute("**/checks");
      // Check recovery without changing the runtimes installed on the test machine.
      await page.route("**/checks", async (route) => {
        const response = await route.fetch();
        const data = await response.json();
        await route.fulfill({
          json: {
            ...data,
            docker: "",
            node: "",
            native: false,
            cargo: false,
            compose: "",
            cpus: null,
            memoryGiB: null,
          },
        });
      });
      await page.locator("#refresh").click();
      await page.locator("#advanced[open]").waitFor();
      assert.ok(await page.locator("#install").isDisabled());
      await page.screenshot({
        path: "build/no-runtime.png",
        animations: "disabled",
      });
      await page.unroute("**/checks");
      await page.route("**/checks", (route) => route.abort(), { times: 1 });
      await page.locator("#refresh").click();
      await page.locator("#retry").click();
      await page.waitForSelector("#install:enabled");
      await page.locator("#advanced summary").click();
    }
    await page.locator("#remote").click();
    assert.equal(await page.locator("#install").isVisible(), false);
    await page.locator("#sshHost").fill("ssh ");
    assert.ok(await page.locator("#copy").isDisabled());
    assert.equal(await page.locator("#snippet").textContent(), "");
    await page.locator("#sshHost").fill("-oProxyCommand=bad");
    assert.equal(await page.locator("#copy").isDisabled(), true);
    await page.locator("#sshHost").fill("ssh demo@home-server");
    assert.match(
      await page.locator("#snippet").textContent(),
      /remote demo@home-server$/,
    );
    await page.screenshot({ path: "build/remote.png", animations: "disabled" });
    await page.locator("#action").selectOption("connect");
    await page.locator("#more summary").click();
    await page.locator("#instance").fill("my-server");
    assert.match(
      await page.locator("#snippet").textContent(),
      /connect --ssh demo@home-server --instance my-server$/,
    );
    await page.locator("#instance").fill("");
    await page.locator("#action").selectOption("remote");
    await page.locator("#customBoard").fill("5679");
    assert.ok(await page.locator("#copy").isDisabled());
    await page.locator("#customBoard").fill("19887");
    assert.match(await page.locator("#snippet").textContent(), /--port 19887$/);
    await page.locator("#customApps").fill("19885");
    assert.ok(await page.locator("#copy").isDisabled());
    await page.locator("#customApps").fill("");
    await page.locator("#customBoard").fill("");
    await page.locator("#more summary").click();
    await page.setViewportSize({ width: 320, height: 740 });
    await page.locator("#agent").click();
    await page.locator("#target").selectOption("remote");
    await page.locator("#agentApps summary").click();
    await page.locator("#agentChoices [value=kuma]").check();
    await page.locator("#profile").selectOption("core");
    assert.match(
      await page.locator("#snippet").textContent(),
      /--services kuma\b/,
    );
    await page.locator("#profile").selectOption("custom");
    await page.locator("#agentServices [value=voice]").check();
    assert.match(
      await page.locator("#snippet").textContent(),
      /--services voice,kuma/,
    );
    await page.locator("#remote").click();
    assert.ok(await page.locator("#agentServices").isHidden());
    assert.doesNotMatch(
      await page.locator("#snippet").textContent(),
      /--services/,
    );
    await page.locator("#agent").click();
    assert.ok(await page.locator("#agentServices [value=voice]").isChecked());
    await page.locator("#agentServices [value=hermes]").check();
    await page.locator("#agentProvider").selectOption("nous-chatgpt");
    assert.match(await page.locator("#snippet").textContent(), /--provider nous privately[\s\S]*Plan sharing/);
    assert.ok(await page.locator("#agentPlanSharing").isVisible());
    await page.locator("#agentProvider").selectOption("gemini");
    assert.ok(await page.locator("#agentPlanSharing").isHidden());
    assert.match(
      await page.locator("#snippet").textContent(),
      /--services hermes,voice,kuma[\s\S]*hermes --provider gemini/,
    );
    await page.locator("#agentServices [value=ai]").check();
    await page.locator("#agentStarter").check();
    assert.match(
      await page.locator("#snippet").textContent(),
      /--services ai,voice,kuma --starter-models/,
    );
    await page.locator("#agentServices [value=ai]").uncheck();
    assert.doesNotMatch(
      await page.locator("#snippet").textContent(),
      /--starter-models/,
    );
    await page.locator("#profile").selectOption("full");
    const prompt = await page.locator("#snippet").textContent();
    assert.ok(
      prompt.includes("agent plan --ssh demo@home-server") &&
        prompt.includes("--services ai,voice,automation,kuma --starter-models"),
    );
    assert.equal(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      true,
    );
    await page.screenshot({
      path: "build/agent.png",
      fullPage: true,
      animations: "disabled",
    });
    await page.locator("#target").selectOption("local");
    assert.doesNotMatch(
      await page.locator("#snippet").textContent(),
      /demo@home-server/,
    );
    await page.locator("#local").click();
    await page.setViewportSize({ width: 1250, height: 875 });
    if (!docker)
      await page.locator("#choose label").getByText("Dashboard only").click();
    if (core) {
      page.on("dialog", (dialog) => dialog.accept());
      for (const input of await page.locator("#options input[value]").all())
        await input.uncheck();
    }
    mkdirSync("build", { recursive: true });
    await page.screenshot({ path: "build/wizard.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: "build/wizard-mobile.png" });
    const payload = page.waitForRequest(
      (req) => req.url() === base + "/install",
    );
    await page.locator("#install").click();
    if (!docker) {
      const body = (await payload).postDataJSON();
      assert.deepEqual(body.choices, []);
      assert.equal(body.starter, false);
      assert.equal(body.mode, "preview");
    }
    await page
      .locator("#open:not([hidden]), #back:not([hidden])")
      .waitFor({ timeout: 1800000 });
    if (await page.locator("#back").isVisible())
      console.error(await page.locator("#status").textContent());
    assert.equal(
      await page.locator("#title").textContent(),
      "Dashboard running",
    );
    await page.screenshot({ path: "build/wizard-ready.png", fullPage: true });
    // Incognito Chromium denies notifications even when the context grants them.
    if (!docker)
      await page.addInitScript(() =>
        Object.defineProperty(Notification, "permission", {
          get: () => "default",
        }),
      );
    await page.locator("#open").click();
    await page.waitForURL((u) => u.origin !== base);
    await page.locator("input[name=key],header, h1").first().waitFor();
    await page.locator("header, h1").first().waitFor({ timeout: 30000 });
    assert.equal(new URL(page.url()).hash, "");
    assert.equal(
      await page.evaluate(async () => (await fetch("/api/snapshot")).status),
      200,
    );
    if (!docker) {
      const guide = page.getByRole("region", { name: "Setup guide" });
      await guide.getByText("Set up chat", { exact: true }).waitFor();
      await guide.getByText("Use my AI agent").click();
      await guide.getByText(/Ask one question at a time/).waitFor();
      await guide.getByText("Set up manually").click();
      await guide.getByText("Set up chat", { exact: true }).click();
      await page.getByText("Connect Hermes", { exact: true }).waitFor();
      await page.locator("#setting-models summary").click();
      await page.screenshot({ path: "build/guide.png", fullPage: true });
      const web = page.locator("#setting-notifications");
      await web.locator("summary").click();
      await web
        .locator("button:enabled")
        .first()
        .waitFor({ timeout: 9000 })
        .catch(async (e) => {
          console.error(await web.innerText());
          throw e;
        });
      assert.equal(
        await page.evaluate(
          async () =>
            new URL((await navigator.serviceWorker.ready).active.scriptURL)
              .pathname,
        ),
        "/push-worker.js",
      );
      await page.screenshot({
        path: "build/web-push.png",
        animations: "disabled",
      });
      // Keep browser vendor traffic off the network while exercising registration and opt-out.
      await page.evaluate(() => {
        let subscription = null;
        PushManager.prototype.getSubscription = async () => subscription;
        PushManager.prototype.subscribe = async ({
          userVisibleOnly,
          applicationServerKey,
        }) => {
          if (!userVisibleOnly) throw Error();
          const p256dh =
            typeof applicationServerKey === "string"
              ? applicationServerKey
              : btoa(String.fromCharCode(...applicationServerKey))
                  .replaceAll("+", "-")
                  .replaceAll("/", "_")
                  .replace(/=+$/, "");
          subscription = {
            toJSON: () => ({
              endpoint: "https://web.push.apple.com/example",
              keys: { auth: "A".repeat(22), p256dh },
            }),
            unsubscribe: async () => {
              subscription = null;
              return true;
            },
          };
          return subscription;
        };
      });
      const config = () =>
        page.evaluate(async () => {
          const { enabled, count } = await (
            await fetch("/api/push/web")
          ).json();
          return { enabled, count };
        });
      await web.getByText("Enable on this device").click();
      await web.getByText("Web notifications are on.").waitFor();
      await web.getByText("On for this device", { exact: true }).waitFor();
      assert.deepEqual(await config(), { enabled: true, count: 1 });
      await page.route("**/api/push/web/test", (route) =>
        route.fulfill({ json: { accepted: true } }),
      );
      await web.getByText("Send web test").click();
      await web.getByText(/Push service accepted/).waitFor();
      await web.getByText("Turn off on this device").click();
      await web.getByText("Web notifications are off.").waitFor();
      await web.getByText("Off for this device", { exact: true }).waitFor();
      assert.deepEqual(await config(), { enabled: false, count: 0 });
      await web.locator("summary").click();
      const phone = await page.context().newPage();
      await phone.setViewportSize({ width: 390, height: 844 });
      await phone.addInitScript(() =>
        Object.defineProperty(navigator, "userAgent", { value: "iPhone" }),
      );
      await phone.goto(new URL("/#services/notifications", page.url()).href);
      await phone.getByText(/in Safari, tap Share/).waitFor();
      await phone.screenshot({
        path: "build/push-iphone.png",
        animations: "disabled",
      });
      await phone.close();
      const denied = await page.context().newPage();
      await denied.addInitScript(() =>
        Object.defineProperty(Notification, "permission", {
          get: () => "denied",
        }),
      );
      await denied.goto(new URL("/#services/notifications", page.url()).href);
      await denied.getByText(/Notifications are blocked/).waitFor();
      assert.ok(await denied.getByText("Enable on this device").isDisabled());
      await denied.close();
      const about = page.locator("#setting-about");
      await about.getByText("Created by ADAM DAG", { exact: true }).click();
      await page.waitForFunction(() => {
        const links = document.querySelector("#setting-about a:last-child");
        return (
          links &&
          links.getBoundingClientRect().bottom <=
            document.querySelector("main footer").getBoundingClientRect().top
        );
      });
      for (const [label, expected] of [
        ["License", "Apache License"],
        ["Credits", "Created by ADAM DAG"],
        ["Third-party notices", "Copyright (c) 2023 LobeHub"],
        ["Web dependencies", "react-dom"],
      ]) {
        const href = await about
          .getByRole("link", { name: label, exact: true })
          .getAttribute("href");
        const response = await page.request.get(new URL(href, page.url()).href);
        assert.equal(response.status(), 200);
        assert.match(response.headers()["content-type"], /^text\/plain/);
        assert.ok((await response.text()).includes(expected), label);
      }
      await page.screenshot({ path: "build/about.png" });
      await page.setViewportSize({ width: 1250, height: 875 });
      await page.screenshot({ path: "build/about-desktop.png" });
      await page.setViewportSize({ width: 390, height: 844 });
      await about.locator("summary").click();
      model.listen(0, "127.0.0.1");
      await once(model, "listening");
      await page.getByText("Ollama", { exact: true }).click();
      await page
        .getByLabel("Server URL")
        .fill("http://127.0.0.1:" + model.address().port);
      await page.getByText("Test and save").click();
      await page.getByText("test-vision", { exact: true }).waitFor();
      await guide.getByText("Choose a chat model").click();
      const chatChoice = page.getByLabel("Chat", { exact: true });
      assert.equal(await chatChoice.inputValue(), "off");
      await chatChoice.selectOption("local:test-vision");
      await page.locator("#setting-models").scrollIntoViewIfNeeded();
      await page.screenshot({ path: "build/ai-open.png" });
      const more = page.getByText("Connect another provider", { exact: true });
      await more.click();
      await page.getByRole("button", { name: "Connect Hermes" }).waitFor();
      await page.getByRole("button", { name: "Other provider" }).waitFor();
      await more.click();
      await page
        .getByLabel("Photos", { exact: true })
        .selectOption("local:test-vision");
      assert.equal(
        await page.getByLabel("Mail summaries and drafts").inputValue(),
        "off",
      );
      await page.getByText("Save AI defaults").click();
      await page.getByText("AI defaults saved").waitFor();
      const testButton = page.getByRole("button", {
        name: "Test chat",
        exact: true,
      });
      page.once("dialog", (dialog) => dialog.accept());
      await testButton.click();
      await page.getByText(/No matching reply/).waitFor();
      assert.ok(await guide.getByText("Test your chat model").isVisible());
      chatWorks = true;
      page.once("dialog", (dialog) => dialog.accept());
      await testButton.click();
      await page.getByText("Chat test passed").waitFor();
      await page.getByText(/Last test passed/).waitFor();
      assert.ok(await guide.getByText("Test your chat model").isHidden());
      await page.locator("#setting-models").scrollIntoViewIfNeeded();
      await page.screenshot({ path: "build/ai-mobile.png" });
      await page.setViewportSize({ width: 1250, height: 875 });
      await page.screenshot({ path: "build/ai-settings.png" });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator("summary").filter({ hasText: "AI defaults" }).click();
      await page.getByText("Daily briefings", { exact: false }).first().click();
      await page.getByPlaceholder("08:00, 17:30").fill("07:30, 18:00");
      await page.getByText("Save schedule").click();
      await page.getByText("Saved", { exact: true }).waitFor();
      await page.locator("summary").filter({ hasText: "Home widgets" }).click();
      await page.getByLabel("Describe your widget").fill("Remind me to finish the first draft.");
      const enableWidgets = page.getByLabel(/Use .* for Home widgets/);
      if (await enableWidgets.isVisible()) await enableWidgets.check();
      await page.getByRole("button", { name: "Create widget" }).click();
      await page.getByLabel("Remove Daily focus from Home").click();
      await page.getByLabel("Restore Daily focus").click();
      await page.getByLabel("Remove Daily focus from Home").waitFor();
      await page.screenshot({ path: "build/wizard-preferences.png" });
      await page.getByText("Open dashboard").click();
      await page.waitForFunction(
        () =>
          document.querySelector('img[alt="Daily focus"]')?.naturalWidth ===
          1092,
      );
      await page.locator("[data-splash]").waitFor({ state: "detached" });
      await page.screenshot({ path: "build/home-phone.png" });
      await page.setViewportSize({ width: 320, height: 718 });
      assert(
        await page.evaluate(
          () => document.querySelector("main").scrollWidth <= innerWidth,
        ),
      );
      await page.setViewportSize({ width: 1250, height: 875 });
      await page.route("**/api/snapshot?fresh=1", (route) => route.abort());
      await page.getByLabel("Refresh dashboard").click();
      await page.getByText(/Server unreachable/).waitFor();
      await page.unroute("**/api/snapshot?fresh=1");
      await page.getByText("Retry now").click();
      await page.getByText(/Server unreachable/).waitFor({ state: "detached" });
      await page
        .locator("header button[aria-pressed]")
        .filter({ hasText: "Ask" })
        .click();
      await page
        .locator('input[accept^="image/"]')
        .setInputFiles({
          name: "test-place.png",
          mimeType: "image/png",
          buffer: Buffer.concat([readFileSync("build/wizard-mobile.png"), Buffer.from("extra-private-data")]),
        });
      await page.getByLabel("Remove photo").waitFor();
      // The photo route is separate from the chat picker, which omits its default.
      await page.getByText(/Photo · .*test-vision/).waitFor();
      assert.equal(await page.getByLabel("Chat model").inputValue(), "");
      const sent = page.waitForRequest((r) => r.url().endsWith("/api/chat"));
      await page.getByLabel("Send", { exact: true }).click();
      const data = (await sent).postDataJSON();
      assert.equal(data.model, "local:test-vision");
      assert.equal(data.images.length, 1);
      assert(data.images[0].startsWith("data:image/jpeg;base64,"));
      const photo = Buffer.from(data.images[0].split(",")[1], "base64");
      assert(!photo.includes("extra-private-data"));
      assert(!photo.includes("Exif\x00\x00"));
      await page
        .getByText("Received the photo", { exact: false })
        .first()
        .waitFor();
      const stopped = page.waitForResponse((r) => r.url().endsWith("/stop"));
      await page.getByLabel("Stop reply").click();
      assert.equal((await stopped).status(), 200);
      await page.getByLabel("New conversation").waitFor();
      await page
        .locator("[data-chat-panel]")
        .getByLabel("Close", { exact: true })
        .click();
      const note = page.getByLabel("Quick note text");
      const returnToPendingNote = async (status) => {
        const nav = page.locator("header nav");
        await nav.getByRole("tab", { name: "Machines" }).click();
        await note.waitFor({ state: "detached" });
        await nav.getByRole("tab", { name: "Home" }).click();
        await note.waitFor();
        await page.getByText(status, { exact: true }).waitFor();
        assert(await page.getByLabel("Clear note").isDisabled());
        assert.equal(await page.getByText("Pin", { exact: true }).count(), 0);
      };
      await note.fill("Review the");
      const clip = Promise.withResolvers();
      await page.route("**/api/transcribe", async (route) => {
        await clip.promise;
        await route.fulfill({ json: { text: "draft" } });
      }, { times: 1 });
      await page.getByLabel("Note audio file").setInputFiles({
        name: "meeting.wav",
        mimeType: "audio/wav",
        buffer: Buffer.from("synthetic recording"),
      });
      await returnToPendingNote("Transcribing…");
      clip.resolve();
      await page.getByText("Pin", { exact: true }).waitFor();
      assert.equal(await note.inputValue(), "Review the draft");
      await page.getByRole("button", { name: "Services", exact: true }).click();
      const settings = page.getByLabel("Search services");
      await settings.waitFor();
      await page.goBack();
      await note.waitFor({ timeout: 5000 });
      assert.equal(await note.inputValue(), "Review the draft");
      await page.goForward();
      await settings.waitFor({ timeout: 5000 });
      await page.goBack();
      await note.waitFor({ timeout: 5000 });
      const pin = Promise.withResolvers();
      await page.route(/\/api\/widgets\/[0-9a-f-]{36}$/, async (route) => {
        await pin.promise;
        await route.fallback();
      }, { times: 1 });
      await page.getByText("Pin", { exact: true }).click();
      await returnToPendingNote("Pinning…");
      assert(await note.isDisabled());
      pin.resolve();
      await page.locator('img[alt="Review the draft"]').waitFor();
      await page.getByText("Add an inbox", { exact: true }).click();
      await page.getByLabel("IMAP host").waitFor();
    }
    console.log("Installer, private handoff and dashboard passed");
  }
} finally {
  if (model.listening) {
    model.closeAllConnections();
    model.close();
  }
  server.kill("SIGINT");
  await browser.close();
}
