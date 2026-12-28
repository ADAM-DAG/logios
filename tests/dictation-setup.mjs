// Private dashboard with a simulated Mac confirmation. No microphone, SSH or model downloads.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const port = createServer().listen(0, "127.0.0.1");
await once(port, "listening");
const binary =
  process.env.LOGIOS_RUST_BINARY || "backend/target/release/logios";
const env = {
  PATH: process.env.PATH,
  LOGIOS_HOME: mkdtempSync(join(tmpdir(), "logios-voice-")),
  LOGIOS_SERVICES: "",
  PORT: String(port.address().port),
  LOGIOS_PLAN_PORT: String(port.address().port),
};
const base = "http://127.0.0.1:" + env.PORT;
await new Promise((r) => port.close(r));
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
    userAgent: "LogiosServer/1",
    viewport: { width: 1100, height: 760 },
  });
  page.setDefaultTimeout(5000);
  let status = "unknown",
    cancel = true,
    tests = 0;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (dialog) => {
    assert.equal(dialog.message(), "Logios Dictation");
    if (dialog.defaultValue() === "status") return dialog.accept("idle");
    assert.equal(dialog.defaultValue(), "install");
    return cancel ? dialog.dismiss() : dialog.accept("busy");
  });
  await page.route("**/api/services*", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const item = json.services.find((s) => s.id === "speech");
    assert.equal(item.docker, true);
    assert.equal(item.managed, false);
    if (status !== "unknown") Object.assign(item, { managed: true, status });
    await route.fulfill({ response, json });
  });
  await page.route("**/api/transcribe", (route) => {
    tests++;
    assert.match(route.request().headers()["content-type"], /multipart/);
    const upload = route.request().postDataBuffer().toString();
    assert.match(upload, /filename="speech\.wav"/);
    assert(!upload.includes("demo.wav"));
    return route.fulfill({ json: { text: "Hello from the test clip." } });
  });
  const ticket = execFileSync(binary, ["ticket"], {
    env,
    encoding: "utf8",
  }).trim();
  await page.goto(base + "/#ticket=" + ticket + "&speech");
  const card = page.locator("#setting-speech");
  const btn = (name) => card.getByRole("button", { name, exact: true });
  const install = btn("Install on this server");
  await install.waitFor();
  await card.getByText("Not installed").waitFor();
  const shot = async (name) => {
    if (process.env.TUTORIAL_SHOTS)
      await card.screenshot({
        path: join(process.env.TUTORIAL_SHOTS, name + ".png"),
        animations: "disabled",
      });
  };
  assert(!(await card.getByLabel("Server URL").isVisible()));
  await shot("install");
  await card.locator("summary").click();
  await card.getByLabel("Server URL").waitFor();
  await card.locator("summary").click();
  await install.click();
  assert(await install.isEnabled());
  cancel = false;
  const finish = (detail) =>
    page.evaluate(
      (detail) =>
        window.dispatchEvent(new CustomEvent("logios:dictation", { detail })),
      detail,
    );
  await install.click();
  await btn("Setting up Whisper…").waitFor();
  await finish("model");
  await card.getByRole("alert").waitFor();
  await install.click();
  await btn("Setting up Whisper…").waitFor();
  status = "up";
  await finish("ready");
  await card.getByText("Running").waitFor();
  assert.equal(await install.count(), 0);
  assert.equal(tests, 0);
  await shot("running");
  await card
    .locator('input[type="file"]')
    .setInputFiles({
      name: "demo.wav",
      mimeType: "audio/wav",
      buffer: Buffer.from("fixture"),
    });
  await card.getByText("Hello from the test clip.").waitFor();
  assert.equal(tests, 1);
  status = "down";
  await page.setViewportSize({ width: 320, height: 680 });
  await page.reload();
  await btn("Start dictation").waitFor();
  await shot("offline");
  assert(await card.evaluate((el) => el.scrollWidth <= el.clientWidth));
  assert.deepEqual(errors, []);
  console.log(
    "Dictation: empty, advanced, cancel, download failure, retry, running, file preview and offline passed.",
  );
} finally {
  child.kill();
  await browser.close();
}
