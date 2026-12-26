// Run against a Rust executable built with Vite's mac-beta mode.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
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
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const heading = (name) =>
    page.getByRole("heading", { name, exact: true }).waitFor();
  const shot = async (label) => {
    if (!process.env.TUTORIAL_SHOTS) return;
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
  await heading("Welcome to Logios");
  assert.equal(
    await page.getByText("Your services", { exact: true }).isVisible(),
    false,
  );
  await shot("welcome");
  await click(/Set up with my AI agent/);
  const pick = (name, value) =>
    page.getByRole("combobox", { name, exact: true }).selectOption(value);
  const picker = page.locator(
    'main[aria-label="Logios setup"] button[aria-pressed]',
  );
  await heading("What would you like to use?");
  assert(await button("Continue").isDisabled());
  assert.equal(await picker.count(), 17);
  for (const name of ["AI chat", "Ollama", "Uptime Kuma", "Custom plugin"])
    await click(name);
  await shot("agent");
  await click("Continue");
  await pick("AI chat", "ollama");
  await pick("Ollama", "ssh");
  await pick("Uptime Kuma", "mac");
  await pick("Custom plugin", "json");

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
    assert(await button("Review plan").isDisabled());
  }
  await host.fill("dev@home-server");
  await page.getByRole("checkbox").check();
  await page
    .getByRole("main", { name: "Logios setup" })
    .evaluate((el) => el.scrollTo(0, 0));
  await shot("configure");
  await click("Review plan");
  await heading("Review your setup");
  await shot("review");
  await click("Copy setup plan");
  await button("Plan copied").waitFor();
  const prompt = await page.evaluate(() => window.copied);
  assert(
    prompt.includes("Custom plugin · JSON data card") &&
      !prompt.includes(link.hostname),
  );
  assert(
    prompt.includes(
      "agent plan --ssh dev@home-server --services ai --starter-models",
    ),
  );
  assert(prompt.includes("agent plan --services kuma"));
  assert(prompt.includes("Chat with Ollama"));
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
  assert.equal(await host.inputValue(), "dev@home-server");
  await pick("AI chat", "chat");
  await pick("Ollama", "existing");
  assert(!(await host.isVisible()));
  await click("Review plan");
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
  await click("Continue");
  await click("Review plan");
  await page.evaluate(() => {
    window.denyClipboard = true;
  });
  await click("Copy setup plan");
  await page.getByText("Press ⌘C to copy the selected instructions.").waitFor();
  const manual = await page
    .getByLabel("Agent instructions")
    .evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd));
  assert.match(manual, /AI chat/);
  assert.doesNotMatch(manual, /home-server|agent plan|GitHub|Custom plugin/);
  await click("Open settings");
  await page.locator("#setting-models[open]").waitFor();
  await click("Setup tour");
  await click(/Walk me through it/);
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
  await click("Use my AI agent");
  await heading("What would you like to use?");
  assert.equal(await picker.count(), 17);
  assert.equal(await button("AI chat").getAttribute("aria-pressed"), "true");
  await page.evaluate(() => {
    window.denyClipboard = false;
  });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await fits();
    await shot("agent-" + width);
    await click("Gitea");
    await click("Continue");
    await pick("Gitea", "ssh");
    await host.fill("a".repeat(255));
    await fits();
    await click("Review plan");
    await fits();
    await click("Back");
    await click("Back");
    await click("Gitea");
    await click("Back");
    await fits();
    await shot("welcome-" + width);
    await click(/Walk me through it/);
    await fits();
    await click("Skip this step");
    await fits();
    await click("Next");
    await fits();
    await click("Back");
    await click("Back");
    await click("Back");
    await click(/Set up with my AI agent/);
  }
  await click("Skip setup");
  await page.getByAltText("My first <note> & reminder").waitFor();
  await page.reload();
  await page.getByLabel("Quick note text").waitFor();
  await page.getByLabel("Services", { exact: true }).click();
  await click("Setup tour");
  await heading("Welcome to Logios");
  await click("Go straight to settings");
  await page.getByText("Your services", { exact: true }).waitFor();
  const ticket = execFileSync(binary, ["ticket"], {
    env,
    encoding: "utf8",
  }).trim();
  await page.goto(link.origin + "/#ticket=" + ticket);
  await page.getByLabel("Quick note text").waitFor();
  console.log(
    "Mac tutorial, agent copy and fallback, note persistence, settings, skip and re-entry passed.",
  );
} finally {
  child.stdin.end();
  await browser.close();
  await exited;
}
