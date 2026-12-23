import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const audio = process.env.LOGIOS_AUDIO_FIXTURE;
const expected = process.env.LOGIOS_AUDIO_EXPECTED;
if (audio && !expected?.trim())
  throw Error("Supply LOGIOS_AUDIO_EXPECTED for this fixture");
if (!process.env.LOGIOS_CONFIG || !process.env.LOGIOS_PROJECT)
  throw Error("Supply isolated project and config");
const browser = await chromium.launch({
  args: audio
    ? [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        "--use-file-for-fake-audio-capture=" + audio,
      ]
    : [],
});
const base = "http://127.0.0.1:" + (process.env.LOGIOS_PORT || 8787);
const key = execFileSync("python3", ["logios.py", "key"], {
  encoding: "utf8",
}).trim();
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 840 },
  });
  const failures = [];
  page.on("pageerror", (err) => failures.push(err.message));
  await page.goto(base);
  await page.getByLabel("Access key").fill(key);
  await page.getByText("Continue", { exact: true }).click();
  await page.waitForFunction(
    () =>
      document.querySelector("h1")?.innerText === "Your services" ||
      document.querySelector("header"),
  );
  if (await page.locator("header").count())
    await page.getByLabel("Services", { exact: true }).click();
  await page.getByRole("heading", { name: "Your services", exact: true }).waitFor();
  await page.screenshot({ path: "build/setup.png" });
  await page.getByText("Open dashboard").click();
  await page.locator("header").waitFor();
  for (const path of ["home", "machines", "mail", "code"]) {
    await page.goto(base + "/#/" + path);
    await page.waitForTimeout(1400);
    const text = await page.locator("body").innerText();
    console.log(path, text.slice(0, 170).replaceAll("\n", " "));
    assert(!/something went wrong|try reloading/i.test(text));
    await page.screenshot({ path: "build/" + path + ".png" });
  }
  await page.goto(base + "/#/home");
  await page.locator("[data-splash]").waitFor({ state: "detached" });
  if (audio) {
    await page.getByText("Record", { exact: true }).click();
    await page.getByText("Transcribe", { exact: true }).waitFor();
    await page.waitForTimeout(3400);
    await page.getByText("Transcribe", { exact: true }).click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[aria-label="Quick note text"]')
          ?.value?.trim() ||
        document.querySelector('[aria-label="Quick note"] [role=alert]'),
      null,
      { timeout: 260000 },
    );
    const normalize = (text) =>
      text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
    const transcript = await page.getByLabel("Quick note text").inputValue();
    assert(
      normalize(transcript).includes(normalize(expected)),
      "Transcript did not contain expected words",
    );
    console.log("Microphone fixture matched expected text");
    await page.getByText("Record", { exact: true }).click();
    await page.getByText("Cancel", { exact: true }).click();
    await page.getByText("Record", { exact: true }).waitFor();
    assert.equal(
      await page.getByLabel("Quick note text").inputValue(),
      transcript,
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(550);
  await page.screenshot({ path: "build/mobile-home.png" });
  await page.getByLabel("Services", { exact: true }).click();
  await page.getByRole("heading", { name: "Your services", exact: true }).waitFor();
  await page.getByText("Mail", { exact: true }).click();
  await page.getByLabel("IMAP host").waitFor();
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.screenshot({ path: "build/phone.png" });
  await page.getByText("Sign out").click();
  await page.getByLabel("Access key").waitFor();
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
