import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const browser = await chromium.launch();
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
  await page.getByText("Your services").waitFor();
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
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("Services", { exact: true }).click();
  await page.getByText("Your services").waitFor();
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
