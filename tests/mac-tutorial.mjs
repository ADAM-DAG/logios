// Run against a Rust executable built with Vite's mac-beta mode.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const binary = process.env.LOGIOS_RUST_BINARY;
assert(binary, "Set LOGIOS_RUST_BINARY to the packaged Mac helper.");
const env = {
  PATH: process.env.PATH,
  LOGIOS_HOME: mkdtempSync(join(tmpdir(), "tutorial-")),
};
const browser = await chromium.launch({ channel: "chrome" });
const child = spawn(binary, ["companion"], { env });
const exited = once(child, "exit");
try {
  const [chunk] = await once(child.stdout, "data");
  const link = new URL(chunk.toString().trim());
  const page = await browser.newPage({
    userAgent: "Mozilla/5.0 LogiosMac/1",
    viewport: { width: 1100, height: 760 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(5000);
  // Do not touch the user's clipboard. Test both outcomes of the copy action.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          if (window.denyClipboard) throw Error();
          window.copied = value;
        },
      },
    });
  });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.name));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const heading = (name) =>
    page.getByRole("heading", { name, exact: true }).waitFor();
  const shot = async (label) => {
    if (!process.env.TUTORIAL_SHOTS) return;
    await page.mouse.move(1, 1);
    await page.waitForTimeout(330);
    await page.screenshot({
      path: join(process.env.TUTORIAL_SHOTS, label + ".png"),
    });
  };
  const fits = async () =>
    assert(
      await page
        .getByRole("main", { name: "Logios setup" })
        .evaluate((node) => node.scrollWidth <= node.clientWidth),
    );
  await page.goto(link.href);
  await heading("Where will your tools run?");
  assert.equal(await button("This Mac").getAttribute("aria-pressed"), "true");
  assert.equal(await page.getByLabel("Dictation preference").count(), 0);
  assert.equal(
    await page.getByText("Your services", { exact: true }).isVisible(),
    false,
  );
  await shot("welcome");
  await click("Set up with AI");
  await heading("Set up with AI");
  await shot("assistant");
  await click("Hermes");
  await page.evaluate(() => {
    window.installCalls = [];
    window.webkit = {
      messageHandlers: {
        linuxSetup: {
          postMessage: async (req) => {
            window.installCalls.push(req);
            if (req.action === "check")
              return {
                host: req.value,
                inventory: {
                  arch: "x86_64",
                  cores: 8,
                  available: 16384,
                  disk: 80,
                  dockerDisk: true,
                  docker: "28",
                  compose: true,
                  python: true,
                },
              };
            if (req.action === "aiPlan")
              return { state: req.starter === "yes" ? "existing" : "ready" };
            if (req.action === "aiInstall") return { error: "Cancelled." };
            throw Error("Unexpected operation");
          },
        },
      },
    };
  });
  await click("Install on server");
  await heading("Choose your server");
  await click("Use Tailscale");
  const serverName = page.getByLabel("SSH host");
  await serverName.fill("-oFoo");
  assert(await button("Check connection and hardware").isDisabled());
  await serverName.fill("ssh sam@workshop");
  await click("Check connection and hardware");
  await click("Review server install");
  await click("Check install plan");
  assert.deepEqual(await page.evaluate(() => window.installCalls.at(-1)), {
    action: "aiPlan",
    profiles: "ai",
    target: "ssh",
    split: "no",
    value: "sam@workshop",
    starter: "no",
  });
  await click("Install Hermes and Ollama");
  await page.getByText("Cancelled.", { exact: true }).waitFor();
  await click("Check install plan");
  await page.getByLabel(/Download starter models/).check();
  assert.equal(await button("Install Hermes and Ollama").count(), 0);
  await page.setViewportSize({ width: 320, height: 844 });
  await shot("server-small");
  assert(
    await page
      .getByRole("dialog")
      .evaluate((node) =>
        Array.from(node.querySelectorAll("div")).every(
          (el) => el.scrollWidth <= el.clientWidth + 1,
        ),
      ),
  );
  await page.setViewportSize({ width: 1100, height: 760 });
  await click("Check install plan");
  await heading("Logios is already installed");
  assert.equal(await button("Install Hermes and Ollama").count(), 0);
  await click("Connect an existing provider");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.evaluate(() => {
    delete window.webkit;
  });
  await page.getByLabel("Server URL").waitFor();
  await click("Set up on Mac");
  await shot("hermes");
  for (const command of [
    "hermes setup",
    "hermes tools",
    "API_SERVER_ENABLED=true",
    "hermes gateway",
  ]) {
    await click("Next");
    await page
      .getByText(command, { exact: command.startsWith("hermes") })
      .first()
      .waitFor();
  }
  await click("Use local address");
  assert.equal(
    await page.getByLabel("Server URL").inputValue(),
    "http://127.0.0.1:8642",
  );
  await click("Ollama");
  await click("Install on server");
  await click("I already have SSH access");
  await page.getByLabel("SSH host").fill("lab");
  await click("Plan without checking");
  await click("Use Terminal instead");
  await click("Folder ready");
  await page
    .getByText(
      "python3 logios.py agent plan --ssh lab --services ai --port 8787 --new-only",
      { exact: true },
    )
    .waitFor();
  await page.keyboard.press("Escape");
  await heading("Hermes + Ollama");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await click("Set up on Mac");
  await click("Next");
  await shot("ollama");
  for (const width of [320, 390, 820]) {
    await page.setViewportSize({ width, height: 844 });
    await fits();
    await shot("assistant-" + width);
  }
  await page.setViewportSize({ width: 1100, height: 760 });
  await click("Use local address");
  assert.equal(
    await page.getByLabel("Server URL").inputValue(),
    "http://127.0.0.1:11434",
  );
  await page
    .getByRole("main", { name: "Logios setup" })
    .getByRole("button", { name: "Back", exact: true })
    .first()
    .click();
  await click("Settings");
  await shot("settings");
  await page.evaluate(() => {
    window.webkit = {
      messageHandlers: {
        linuxSetup: {
          postMessage: async (req) => {
            if (req.action === "listStacks") return { hosts: ["lab"] };
            if (req.action === "openStack") {
              window.opened = req;
              return { state: "opened" };
            }
            throw Error("Unexpected machine action");
          },
        },
      },
    };
  });
  await click("Machines");
  await click("lab");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => window.opened.target), "ssh");
  assert.equal(await page.evaluate(() => window.opened.value), "lab");
  await click("Machines");
  await click("Connect a server");
  await page
    .getByRole("textbox", { name: /^Server address/ })
    .fill("ssh sam@workshop");
  await page.getByLabel(/Remember this address/).check();
  await shot("connect-machine");
  await click("Open in Logios");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => window.opened.remember), "yes");
  assert.equal(await page.evaluate(() => window.opened.value), "sam@workshop");
  await click("Machines");
  await click("Docker on this Mac");
  await click("Open in Logios");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => window.opened.target), "mac");
  assert.equal(await page.evaluate(() => window.opened.value), "");
  await page.evaluate(() => {
    delete window.webkit;
  });
  await page.locator("#setting-hermes > button").click();
  await page
    .locator("#setting-hermes")
    .getByRole("button", { name: "Set up on Mac" })
    .click();
  await shot("settings-hermes");
  await page
    .locator("#setting-hermes")
    .getByRole("button", { name: "Install on server" })
    .click();
  await heading("Choose your server");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.locator("#setting-hermes > button").click();
  await click("Setup planner");
  // A dashboard without AI can still use any plugin.
  await click("Set up manually");
  await heading("What would you like AI to help with?");
  const dictation = page.getByLabel("Dictation preference");
  assert.equal(await dictation.locator("option[value=ssh]").count(), 0);
  await click("Choose plugins");
  assert(await button("Set up tools").isDisabled());
  await click("Custom plugin");
  await click("Set up tools");
  await click("Review plan");
  assert.equal(await button("Copy setup plan").isVisible(), false);
  assert.equal(
    await page.locator("main[aria-label='Logios setup'] code").count(),
    0,
  );
  await click("Custom plugin");
  await page.locator("#setting-custom").getByLabel("Service name").waitFor();
  await click("Resume setup");
  await heading("Review your setup");
  await click("Plugins");
  await click("Custom plugin");
  await click("GitHub");
  await click("Set up tools");
  await click("Review plan");
  await page.getByText("Get help from my AI agent", { exact: true }).click();
  await click("Copy setup plan");
  await button("Plan copied").waitFor();
  const onlyPlugin = await page.evaluate(() => window.copied);
  assert.match(onlyPlugin, /GitHub/);
  assert.doesNotMatch(onlyPlugin, /AI chat|Whisper|agent plan|--ssh/);
  await click("Plugins");
  await click("GitHub");
  await click("AI tools");
  await click("Typo Bouncer");
  await shot("proofread");
  await page.getByLabel("Typo Bouncer preference").selectOption("provider");
  await click("Typo Bouncer");
  await click("Dictation");
  await shot("dictation");
  await page.getByLabel("Dictation preference").selectOption("existing");
  await click("Dictation");
  await page.getByLabel("AI chat preference").selectOption("hermes");
  await page.getByLabel("Email AI preference").selectOption("chatgpt");
  await shot("plan-setup");
  await page.getByLabel("Email AI preference").selectOption("ollama");
  await shot("email");
  await click("Choose plugins");
  for (const name of ["Hermes", "Ollama", "Mail"])
    assert.equal(await button(name).getAttribute("aria-pressed"), "true");
  await click("Set up tools");
  await shot("email-details");
  await click("Review plan");
  await shot("email-review");
  await page.getByText("Get help from my AI agent", { exact: true }).click();
  await click("Copy setup plan");
  await button("Plan copied").waitFor();
  const split = await page.evaluate(() => window.copied);
  assert.match(split, /AI chat · Hermes/);
  assert.match(split, /Email AI · Ollama/);
  assert.match(split, /Mail · Read-only inbox/);
  assert.doesNotMatch(split, /--services/);
  await click("Plugins");
  await click("Mail");
  await click("AI tools");
  assert.equal(await page.getByLabel("Email AI preference").inputValue(), "");
  await page.getByLabel("AI chat preference").selectOption("ollama");
  await shot("chat");
  await click("Back");
  await heading("Where will your tools run?");
  await shot("mac");
  await click("Mac + Linux server");
  await shot("server-choices");
  await click("Set up a spare computer");
  await heading("Create an Ubuntu USB");
  await page.getByText(/Flashing erases the selected USB stick/).waitFor();
  assert.equal(await page.getByText(/both drives|entire disk/).count(), 0);
  await shot("usb");
  await click("Download Ubuntu Server LTS");
  assert.equal(
    await button("Download Ubuntu Server LTS").getAttribute("aria-pressed"),
    "true",
  );
  await page.getByText("Get help from my AI agent", { exact: true }).click();
  await click("Copy task for my agent");
  await button("Task copied").waitFor();
  assert.match(await page.evaluate(() => window.copied), /signed checksums/);
  await click("My USB is ready");
  await page.getByText(/entire disk erases/).waitFor();
  await shot("install");
  await click("Back");
  await heading("Create an Ubuntu USB");
  assert.equal(
    await button("Download Ubuntu Server LTS").getAttribute("aria-pressed"),
    "true",
  );
  await click("My USB is ready");
  await click("Linux is installed");
  await heading("Prepare the Linux computer");
  await click("Back");
  await heading("Install Ubuntu on the laptop");
  await click("Change method");
  await page.evaluate(() => {
    window.webkit = {
      messageHandlers: {
        linuxSetup: {
          postMessage: async ({ action, value }) => {
            if (action === "check" && window.failure)
              return {
                host: value,
                issue: window.failure,
                paired: !!window.paired,
              };
            if (action === "installer") return { saved: "yes" };
            if (action === "export") return { key: "fixture-mac" };
            if (action === "pair" && value !== "034567")
              return { error: "No match." };
            return {
              host: action === "check" ? value : "sam@192.168.1.42",
              inventory: {
                memory: 8192,
                available: 4096,
                disk: 100,
                arch: "x86_64",
                cores: 4,
                python: true,
                gpu: "",
                compose: false,
                docker: "",
                battery: true,
              },
            };
          },
        },
      },
    };
  });
  await click("Use Tailscale");
  await heading("Connect over Tailscale");
  const address = page.getByLabel("SSH host");
  await click("Find my Tailscale address");
  await click("Next");
  await page.getByText(/tailscale ip -4/).waitFor();
  await shot("tail-guide");
  await click("Next");
  await click("Return to setup");
  await address.fill("ssh workshop");
  assert.equal(await address.inputValue(), "workshop");
  const failAs = (issue) =>
    page.evaluate((value) => {
      window.failure = value;
    }, issue);
  for (const [issue, message] of [
    ["auth", "SSH rejected the login"],
    ["changed", "The server identity changed"],
    ["trust", "Verify this computer first"],
    ["approval", "Tailscale needs your approval"],
    ["dns", "Your Mac can’t find that name"],
    ["refused", "The computer refused SSH"],
    ["python", "SSH worked. Python didn’t start."],
    ["report", "Couldn’t read the hardware report"],
    ["platform", "This computer isn’t running Linux"],
  ]) {
    await failAs(issue);
    await click(
      issue === "auth" ? "Check connection and hardware" : "Try again",
    );
    await heading(message);
    if (issue === "changed") {
      assert.equal(await button("Plan without checking").count(), 0);
      assert.equal(
        await page.locator("main[aria-label='Logios setup'] code").count(),
        0,
      );
    }
    await shot("issue-" + issue);
    if (issue === "trust") {
      await click("Compare on Mac");
      await page.getByText(/Only type yes/).waitFor();
      await shot("compare");
      await click("Linux fingerprint");
    }
  }
  await failAs("auth");
  await page.evaluate(() => {
    window.paired = true;
  });
  await click("Try again");
  await page.getByText(/pairing helper’s key/).waitFor();
  assert.equal(
    await page.locator("main[aria-label='Logios setup'] code").count(),
    0,
  );
  await page.evaluate(() => {
    window.paired = false;
  });
  await failAs(null);
  await click("Try again");
  await page.getByText(/Connected over SSH/).waitFor();
  await click("Choose tools");
  await heading("What would you like AI to help with?");
  await click("Back");
  await address.fill("sam@100.101.102.103");
  await click("Check connection and hardware");
  await page.getByText(/Connected over SSH/).waitFor();
  await page.getByLabel("SSH host").fill("sam@workshop.tailnet.ts.net");
  await shot("tailscale");
  await click("Check connection and hardware");
  await page.getByText(/Connected over SSH/).waitFor();
  await click("Change method");
  await click("I already have Linux");
  await click("Set up SSH on Ubuntu");
  await page.getByText("systemctl is-active ssh").waitFor();
  await shot("ubuntu-ssh");
  await click("Next");
  await click("Previous");
  await page.getByRole("dialog").getByRole("button", { name: "Back" }).click();
  await click("Save pairing helper");
  const code = page.getByLabel("Code from the laptop");
  await click("Using a USB drive without a desktop?");
  await page.getByText(/lsblk/).waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Back" }).click();
  await code.fill("123456");
  await click("Pair and check");
  await page.getByText("No match.").waitFor();
  await code.fill("034567");
  await shot("pair");
  await click("Pair and check");
  await page.getByText(/Keep AI models/).waitFor();
  await click("Check again");
  await page.getByText(/Connected over SSH/).waitFor();
  await shot("checked");
  await page.getByText("Get help from my AI agent", { exact: true }).click();
  await click("Copy task for my agent");
  await button("Task copied").waitFor();
  const task = await page.evaluate(() => window.copied);
  assert.match(task, /--ssh sam@192.168.1.42/);
  assert.doesNotMatch(task, /fixture-mac|034567/);
  await page.getByLabel("SSH host").fill("changed");
  assert.equal(await page.getByText(/Connected over SSH/).count(), 0);
  await click("Change method");
  await click("I already have SSH access");
  const pick = (name, value) =>
    page.getByRole("combobox", { name, exact: true }).selectOption(value);
  const picker = page.locator(
    'main[aria-label="Logios setup"] button[aria-pressed]',
  );
  const host = page.getByLabel("SSH host");
  for (const bad of [
    "",
    "-x",
    "user:password@demo",
    "a;echo",
    "a a",
    "https://example.test",
    "x".repeat(256),
  ]) {
    await host.fill(bad);
    assert(await button("Check connection and hardware").isDisabled());
  }
  await host.fill("dev@home-server");
  await shot("machines");
  await click("Plan without checking");
  assert.equal(
    await page.getByLabel("AI chat preference").inputValue(),
    "ollama",
  );
  await dictation.selectOption("ssh");
  await page.getByText(/Docker dashboard on dev@home-server/).waitFor();
  await shot("dictation-server");
  await click("Choose plugins");
  await heading("Choose your plugins");
  assert.equal(await picker.count(), 15);
  assert.equal(await button("Ollama").getAttribute("aria-pressed"), "true");
  for (const name of ["Uptime Kuma", "Custom plugin"]) await click(name);
  await shot("plugins");
  await click("Set up tools");
  assert.equal(
    await page
      .getByRole("combobox", { name: "Dictation", exact: true })
      .inputValue(),
    "ssh",
  );
  await pick("AI chat", "ollama");
  await click("Linux server");
  assert.equal(
    await page.getByLabel("Uptime Kuma", { exact: true }).inputValue(),
    "ssh",
  );
  await click("This Mac");
  assert.equal(
    await page.getByLabel("Ollama", { exact: true }).inputValue(),
    "mac",
  );
  await pick("Dictation", "ssh");
  await pick("Ollama", "ssh");
  await pick("Uptime Kuma", "mac");
  await pick("Custom plugin", "json");
  await page.getByRole("checkbox").check();
  await page
    .getByRole("main", { name: "Logios setup" })
    .evaluate((el) => el.scrollTo(0, 0));
  await shot("configure");
  await click("Review plan");
  await heading("Review your setup");
  await shot("review");
  await click("Docker setup · dev@home-server");
  await shot("server-tools");
  await click("Use Terminal instead");
  await click("Extract by hand");
  await heading("Open the app folder");
  await click("Next");
  await click("Next");
  await click("Return to setup");
  await click("Save installer folder");
  await page.getByText(/Installer saved/).waitFor();
  await shot("folder");
  await click("Folder ready");
  await click("Copy");
  assert.match(
    await page.evaluate(() => window.copied),
    /agent plan --ssh dev@home-server/,
  );
  assert(await button("Review install").isDisabled());
  await page.getByRole("dialog").getByRole("checkbox").check();
  await shot("plan-docker");
  await click("Review install");
  await shot("install-docker");
  await click("Check status");
  await click("Connect");
  await page
    .getByText("python3 logios.py connect --ssh dev@home-server")
    .waitFor();
  await shot("commands");
  await click("Back to review");
  await page.getByRole("button", { name: "Use Terminal instead" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.getByText("Get help from my AI agent", { exact: true }).click();
  await click("Copy setup plan");
  await button("Plan copied").waitFor();
  const prompt = await page.evaluate(() => window.copied);
  assert(
    prompt.includes("Custom plugin · JSON data card") &&
      !prompt.includes(link.hostname),
  );
  assert(
    prompt.includes(
      "agent plan --ssh dev@home-server --port 19887 --n8n-port 19679 --services voice,ai --starter-models",
    ),
  );
  assert(prompt.includes("agent plan --services kuma"));
  assert(prompt.includes("AI chat · Ollama"));
  assert(prompt.includes("Logios-Setup.zip") && !prompt.includes("Mail ·"));
  // Test the generated port and helper instructions on a disposable board.
  assert(!prompt.includes(link.hash.slice(8)));
  const port = prompt.match(/PORT=(\d+) /)?.[1];
  assert.equal(port, link.port);
  const service = (...args) =>
    JSON.parse(
      execFileSync(binary, ["service-client", ...args], {
        env: { ...env, PORT: port },
        encoding: "utf8",
        input: JSON.stringify({
          name: "Private saved card",
          url: "https://example.invalid",
          mode: "link",
        }),
      }),
    );
  assert(service("test", "custom-demo").ok);
  assert(!service("list").services.some((s) => s.id === "custom-demo"));
  assert(service("save", "custom-demo").ok);
  assert(service("list").services.some((s) => s.id === "custom-demo"));
  await click("Back");
  await click("Back");
  await click("Back");
  assert.equal(await dictation.inputValue(), "ssh");
  await click("Back");
  assert.equal(await host.inputValue(), "dev@home-server");
  await click("Use existing services");
  assert.equal(await dictation.inputValue(), "setup");
  assert.equal(await dictation.locator("option[value=ssh]").count(), 0);
  await dictation.selectOption("");
  await click("Choose plugins");
  await click("Set up tools");
  assert.equal(
    await page.getByRole("combobox", { name: "Ollama" }).inputValue(),
    "setup",
  );
  assert.equal(await page.locator("option[value=ssh]").count(), 0);
  await pick("AI chat", "chat");
  await pick("Ollama", "existing");
  assert(!(await host.isVisible()));
  await click("Review plan");
  await page.getByText("Get help from my AI agent", { exact: true }).click();
  await click("Copy setup plan");
  await button("Plan copied").waitFor();
  assert.doesNotMatch(
    await page.evaluate(() => window.copied),
    /home-server|--ssh|--starter-models/,
  );
  await click("Back");
  await click("Back");
  for (const name of ["Ollama", "Uptime Kuma", "Custom plugin"])
    await click(name);
  await click("Continue without plugins");
  await click("Review plan");
  await page.evaluate(() => {
    window.denyClipboard = true;
  });
  await page.getByText("Get help from my AI agent", { exact: true }).click();
  await click("Copy setup plan");
  await page.getByText("Press ⌘C to copy the selected instructions.").waitFor();
  const manual = await page
    .getByLabel("Agent instructions")
    .evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd));
  assert.match(manual, /AI chat/);
  assert.doesNotMatch(manual, /home-server|agent plan|GitHub|Custom plugin/);
  await click("Open AI defaults");
  await page.locator("#setting-models[open]").waitFor();
  await click("Connect ChatGPT plan");
  await page.getByRole("link", { name: "Continue with ChatGPT" }).waitFor();
  await page
    .locator("#setting-models")
    .evaluate((el) => el.scrollIntoView({ block: "start" }));
  await shot("plan-opt-in");
  await page
    .locator("#setting-models")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await click("Resume setup");
  await heading("Review your setup");
  await click("Open AI defaults");
  await click("Setup tour");
  await heading("Pin your first note");
  assert(await button("Pin to Home").isDisabled());
  await page
    .getByLabel("Quick note", { exact: true })
    .fill("My first <note> & reminder");
  await shot("note");
  await click("Pin to Home");
  await page.getByText("Pinned to Home").waitFor();
  await click("Next");
  await heading("Write in any app");
  await shot("writing");
  await click("Back");
  assert(await page.getByText("Pinned to Home").isVisible());
  await click("Next");
  await click("Next");
  await heading("What would you like to connect?");
  await shot("connect");
  await click(/Custom plugin/);
  await page.locator("#setting-custom").getByLabel("Service name").waitFor();
  await click("Setup planner");
  await heading("Where will your tools run?");
  assert.equal(await picker.count(), 2);
  await page.evaluate(() => {
    window.denyClipboard = false;
  });
  for (const width of [820, 390, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await fits();
    await shot("welcome-" + width);
    const startButton = await button("Set up manually").boundingBox();
    assert(startButton && startButton.y + startButton.height <= 700);
    await click("Mac + Linux server");
    await click("Set up a spare computer");
    await fits();
    await shot("usb-" + width);
    await click("My USB is ready");
    await fits();
    await shot("install-" + width);
    await click("Change method");
    await click("I already have Linux");
    await fits();
    await shot("linux-" + width);
    await click("Use Tailscale");
    await page.getByLabel("SSH host").fill("sam@100.101.102.103");
    await fits();
    await click("Change method");
    await click("I already have SSH access");
    await host.fill("a".repeat(255));
    await fits();
    await failAs("trust");
    await click("Check connection and hardware");
    await heading("Verify this computer first");
    await click("Compare on Mac");
    await fits();
    await failAs(null);
    await host.fill("workshop");
    await click("Plan without checking");
    assert.equal(await picker.count(), 4);
    assert.equal(await button("AI chat").getAttribute("aria-pressed"), "true");
    await dictation.selectOption("ssh");
    await fits();
    await dictation.selectOption("");
    await click("Choose plugins");
    await click("Gitea");
    await fits();
    await click("Set up tools");
    await pick("Gitea", "ssh");
    await fits();
    await click("Review plan");
    await fits();
    await click("Back");
    await click("Back");
    await click("Gitea");
    await click("Back");
    await click("Back");
    await click("Change method");
    await click("This Mac");
    await click(/Walk me through it/);
    await fits();
    await click("Skip this step");
    await fits();
    await click("Next");
    await fits();
    await click("Back");
    await click("Back");
    await click("Back");
  }
  await click("Skip setup");
  await page.getByAltText("My first <note> & reminder").waitFor();
  await page.reload();
  await page.getByLabel("Quick note text").waitFor();
  await page.getByLabel("Services", { exact: true }).click();
  await click("Setup planner");
  await heading("Where will your tools run?");
  await click("AI defaults");
  await page.locator("#setting-models[open]").waitFor();
  await page.getByText("Your services", { exact: true }).waitFor();
  await page.setViewportSize({ width: 1100, height: 760 });
  await click("Set up with AI");
  await click("Ollama");
  await click("Connect existing");
  const calls = [];
  const provider = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/api/tags")
      return res.end(JSON.stringify({ models: [{ name: "sample" }] }));
    let body = "";
    for await (const part of req) body += part;
    calls.push(JSON.parse(body));
    const content =
      calls.length === 1
        ? '["inbox","install-command"]'
        : '["inbox","email-summaries-and-drafts","notifications"]';
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  }).listen(0, "127.0.0.1");
  await once(provider, "listening");
  try {
    await page
      .getByLabel("Server URL")
      .fill("http://127.0.0.1:" + provider.address().port);
    await click("Test and save");
    await click("Two inboxes with AI summaries");
    await shot("goal");
    assert.equal(calls.length, 0);
    await click("Suggest setup");
    await page.getByText(/No usable suggestions/).waitFor();
    await click("Suggest setup");
    await heading("Your draft setup");
    await shot("draft");
    assert.equal(calls.length, 2);
    assert.equal(calls[1].model, "sample");
    assert.equal(calls[1].messages.length, 1);
    assert.match(calls[1].messages[0].content, /Two inboxes with AI summaries/);
    assert.doesNotMatch(
      JSON.stringify(calls),
      /127.0.0.1|home-server|My first|custom-demo/,
    );
    assert.equal(
      (await (await page.request.get(link.origin + "/api/chat/models")).json())
        .routes.mail,
      "off",
    );
    const mailConsent = page.getByRole("checkbox", {
      name: /Mail summaries and drafts/,
    });
    assert.equal(await mailConsent.isChecked(), false);
    await mailConsent.check();
    await click("Save AI defaults and review");
    await heading("Choose how each tool runs");
    const defaults = (
      await (await page.request.get(link.origin + "/api/chat/models")).json()
    ).routes;
    assert.equal(defaults.mail, "local:sample");
    assert.equal(defaults.chat, "off");
    assert.equal(defaults.vision, "off");
    assert.equal(
      await page.getByLabel("Email AI", { exact: true }).inputValue(),
      "ollama",
    );
    await click("Remove Notifications");
    await click("Review plan");
    await click("Mail");
    await page.locator("#setting-mail button[aria-expanded=true]").waitFor();
    await shot("mail-step");
  } finally {
    provider.close();
  }
  const ticket = execFileSync(binary, ["ticket"], {
    env,
    encoding: "utf8",
  }).trim();
  await page.goto(link.origin + "/#ticket=" + ticket);
  await page.getByLabel("Quick note text").waitFor();
  console.log(
    "Mac tutorial, agent copy and fallback, note persistence, settings, skip and re-entry passed.",
  );
  assert.deepEqual(pageErrors, []);
} finally {
  child.stdin.end();
  await browser.close();
  await exited;
}
