import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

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
  const page = await browser.newPage({
    viewport: { width: 1250, height: 875 },
  });
  await page.goto(url);
  await page.getByText("What should run here?").waitFor();
  assert.equal(new URL(page.url()).hash, "");
  if (stop) {
    page.on("dialog", (dialog) => dialog.accept());
    await page.locator("#stop").click();
    await page
      .getByText("Logios is stopped", { exact: true })
      .waitFor({ timeout: 180000 });
    console.log("Installer stopped the selected stack");
  } else {
    if (!docker) await page.getByText("Dashboard only").click();
    if (core) {
      page.on("dialog", (dialog) => dialog.accept());
      for (const input of await page.locator("#options input").all())
        await input.uncheck();
    }
    mkdirSync("build", { recursive: true });
    await page.screenshot({ path: "build/wizard.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: "build/wizard-mobile.png" });
    await page.locator("#install").click();
    await page
      .locator("#open:not([hidden]), #back:not([hidden])")
      .waitFor({ timeout: 1800000 });
    if (await page.locator("#back").isVisible())
      console.error(await page.locator("#status").textContent());
    assert.equal(await page.locator("#title").textContent(), "Logios is ready");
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
      await page.getByText("Daily briefings", { exact: false }).first().click();
      await page.getByPlaceholder("08:00, 17:30").fill("07:30, 18:00");
      await page.getByText("Save schedule").click();
      await page.getByText("Saved", { exact: true }).waitFor();
      await page.locator("summary").filter({ hasText: "Home widgets" }).click();
      await page.getByLabel("Widget name").fill("Daily focus");
      await page
        .getByLabel("Widget text")
        .fill("<h1>Focus</h1><p>Finish the first draft</p>");
      await page.getByText("Add to Home").click();
      await page.getByText("Daily focus", { exact: true }).waitFor();
      await page.screenshot({ path: "build/wizard-preferences.png" });
      await page.getByText("Open dashboard").click();
      await page.waitForFunction(
        () =>
          document.querySelector('img[alt="Daily focus"]')?.naturalWidth ===
          1092,
      );
      await page.setViewportSize({ width: 1250, height: 875 });
      await page
        .locator("header button[aria-pressed]")
        .filter({ hasText: "Ask" })
        .click();
      await page
        .locator('input[accept^="image/"]')
        .setInputFiles("build/wizard-mobile.png");
      await page.getByLabel("Remove photo").waitFor();
      const sent = page.waitForRequest((r) => r.url().endsWith("/api/chat"));
      await page.getByLabel("Send", { exact: true }).click();
      const data = (await sent).postDataJSON();
      assert.match(data.images[0].slice(0, 22), /^data:image\/png;base64,/);
    }
    console.log("Installer, private handoff and dashboard passed");
  }
} finally {
  server.kill("SIGINT");
  await browser.close();
}
