import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";

if (
  !process.env.LOGIOS_CONFIG ||
  !process.env.LOGIOS_PROJECT ||
  !process.env.LOGIOS_PORT
)
  throw Error("Run only with the isolated FreeScout fixture project");
const base = "http://127.0.0.1:" + process.env.LOGIOS_PORT;
const browser = await chromium.launch();
try {
  mkdirSync("build", { recursive: true });
  const page = await browser.newPage({
    viewport: { width: 1250, height: 840 },
  });
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const key = execFileSync("python3", ["logios.py", "key"], {
    encoding: "utf8",
  }).trim();
  assert.equal(
    (await page.request.get(base + "/api/history/files/freescout:1")).status(),
    401,
  );
  assert.equal(
    (
      await page.request.post(base + "/api/history/search", { data: { q: "" } })
    ).status(),
    401,
  );
  const login = await page.request.post(base + "/api/login", { data: { key } });
  assert(login.ok());
  await page.goto(base + "/#services/migration");
  await page.getByLabel("FreeScout app container").fill("freescout-app-1");
  await page.getByText(/3 conversations · 6 messages/).waitFor();
  await page.screenshot({ path: "build/import.png" });
  await page.getByText("Open dashboard").click();
  await page.locator("header").waitFor();
  await page.goto(base + "/#/mail");
  await page.getByLabel("Search mail history").waitFor();
  await page.getByText(/Thanks! I attached/).waitFor();
  await page.getByText(/earlier messages/).click();
  await page.locator('[data-kind="note"] button').click();
  await page
    .getByText("Check the margins on page 2.", { exact: true })
    .last()
    .waitFor();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "build/history.png" });
  const link = page.getByRole("link", { name: "Proof.txt" });
  const response = await page.request.get(
    base + (await link.getAttribute("href")),
  );
  assert.equal(await response.text(), "Proof");
  assert.match(response.headers()["content-disposition"], /^attachment/);
  const term = page.getByLabel("Search mail history");
  await term.fill("page 2");
  await page.getByText("1 conversation", { exact: true }).waitFor();
  await term.fill("not a real message");
  await page.getByText("No matching conversations").waitFor();
  await term.clear();
  await page.getByText("3 conversations", { exact: true }).waitFor();
  await page.getByLabel("Filter by status").selectOption("waiting");
  await page.getByText("FreeScout #321").waitFor();
  await page.getByLabel("Filter by status").selectOption("");
  await page.getByText("FreeScout #320").waitFor();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole("button", { name: /Print proof/ }).click();
    await link.waitFor();
    assert(
      await page.evaluate(() =>
        [...document.querySelectorAll("section")].every(
          (el) => el.scrollWidth <= el.clientWidth + 1,
        ),
      ),
    );
    await page.screenshot({ path: "build/thread-" + width + ".png" });
    await page.getByLabel("Back to history").click();
    await page.screenshot({ path: "build/list-" + width + ".png" });
  }
  assert.deepEqual(errors, []);
  console.log("History, filters, notes, attachments and phone layouts passed");
} finally {
  await browser.close();
}
