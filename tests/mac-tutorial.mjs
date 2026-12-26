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
  await page.getByRole("combobox").selectOption("custom");
  await click("Copy instructions");
  await button("Copied").waitFor();
  const prompt = await page.evaluate(() => window.copied);
  assert(prompt.includes("Custom plugin") && !prompt.includes(link.hostname));
  await page.evaluate(() => {
    window.denyClipboard = true;
  });
  await page.getByRole("combobox").selectOption("models");
  await click("Copy instructions");
  await page.getByText("Press ⌘C to copy the selected instructions.").waitFor();
  assert.match(await page.evaluate(() => getSelection().toString()), /AI chat/);
  await click("Open settings for AI chat");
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
  await heading("Set up with your AI agent");
  await shot("agent");
  await page.evaluate(() => {
    window.denyClipboard = false;
  });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await fits();
    await shot("agent-" + width);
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
