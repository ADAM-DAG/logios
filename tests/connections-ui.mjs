import { chromium } from "playwright-core";
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const root = mkdtempSync(join(tmpdir(), "logios-connections-"));
const port = createServer().listen(0, "127.0.0.1");
await once(port, "listening");
const env = {
  PATH: process.env.PATH,
  PORT: String(port.address().port),
  LOGIOS_HOME: root,
};
const base = "http://127.0.0.1:" + env.PORT;
port.close();
mkdirSync("build", { recursive: true });
const browser = await chromium.launch(
  process.platform === "darwin" ? { channel: "chrome" } : {},
);
const child = spawn(
  process.execPath,
  ["--import", "./tests/fixtures/connection-providers.mjs", "server/index.mjs"],
  { env, stdio: "inherit" },
);
try {
  for (let n = 0; n < 80; n++) {
    if (await fetch(base + "/api/health").catch(() => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const key = execFileSync(process.execPath, ["server/key.mjs"], {
    env,
    encoding: "utf8",
  }).trim();
  const page = await browser.newPage({
    viewport: { width: 1280, height: 940 },
  });
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  assert.ok(
    (await page.request.post(base + "/api/login", { data: { key } })).ok(),
  );
  await page.goto(base);
  const search = page.getByLabel("Search services");
  await search.fill("nonsense");
  await page.getByText("No matching services").waitFor();
  await search.press("Escape");
  const secret = randomBytes(24).toString("hex");
  const submit = async (section, id, status) => {
    const reply = page.waitForResponse(
      (r) =>
        r.url() === base + "/api/services/" + id &&
        r.request().method() === "PUT",
    );
    await section.getByText("Test and save").click();
    assert.equal((await reply).status(), status);
  };
  const screen = async (name) => {
    await page.screenshot({
      path: "build/" + name + ".png",
      animations: "disabled",
    });
  };
  for (const [id, query] of [
    ["github", "git"],
    ["vikunja", "vik"],
    ["homeassistant", "home assist"],
  ]) {
    await search.fill(query);
    const section = page.locator("#setting-" + id);
    await section.locator("button").first().click();
    if (id === "github") {
      await section.getByLabel("GitHub repository").fill("invalid");
      await submit(section, id, 400);
      await section
        .getByRole("alert")
        .getByText(/owner\/repository/)
        .waitFor();
      await section.getByLabel("GitHub repository").fill("studio/workbench");
    } else {
      await section
        .getByLabel("Server URL")
        .fill(
          id === "vikunja"
            ? "https://tasks.example.org"
            : "https://home.example.org",
        );
      await section.getByLabel("Credential").fill(secret);
      if (id === "homeassistant") {
        const entities = section.getByLabel("Entity IDs");
        await entities.fill("sensor.study, sensor.missing");
        await submit(section, id, 422);
        await section.getByText(/could not be read/).waitFor();
        await entities.fill(
          "sensor.study, sensor.solar, light.hall, sensor.garden",
        );
        await section.getByLabel("Credential").fill(secret);
      }
    }
    await submit(section, id, 200);
    await section.locator("button[aria-expanded=false]").waitFor();
    await section
      .getByText(id === "homeassistant" ? "Partial" : "Connected", {
        exact: true,
      })
      .waitFor();
  }
  await page.getByLabel("Clear search").click();
  await page.getByText(/2 connected · 1 partial/).waitFor();
  await screen("connections");
  const widgets = page.locator("#setting-widgets");
  await widgets.locator("summary").click();
  await widgets.getByLabel("Hide Vikunja card").click();
  await widgets.getByLabel("Show Vikunja card").waitFor();
  const hidden = await (await page.request.get(base + "/api/snapshot")).json();
  assert.ok(!hidden.overview.panels.vikunja);
  assert.ok(
    hidden.overview.services.some(
      (s) => s.id === "vikunja" && s.status === "up",
    ),
  );
  await widgets.getByLabel("Show Vikunja card").click();
  await widgets.getByLabel("Hide Vikunja card").waitFor();
  await widgets.locator("summary").click();
  const alerts = page.locator("#setting-alerts");
  await alerts.locator("summary").click();
  await alerts.getByText("Turn on service alerts").click();
  await alerts.getByText("Turn off service alerts").waitFor();
  await page.reload();
  await alerts.getByText(/On · checks every two minutes/).waitFor();
  await alerts.locator("summary").click();
  await alerts.getByText("Turn off service alerts").click();
  await alerts.getByText("Turn on service alerts").waitFor();
  for (const resource of ["services", "snapshot"]) {
    const text = await (
      await page.request.get(base + "/api/" + resource)
    ).text();
    assert(
      !text.includes(secret) &&
        !text.includes("not-for-the-board") &&
        !text.includes("ignore.example"),
    );
    if (resource === "services") assert(!text.includes("Renew the studio"));
  }
  await page.getByText("Open dashboard").click();
  const pulls = page.getByRole("region", { name: "Pull requests" });
  await pulls.getByText("Show 2 more").click();
  await pulls.getByText("Update the setup guide").waitFor();
  await pulls.getByText("Show less").click();
  assert.equal(
    await pulls
      .getByText("Restore the sidebar on small screens")
      .locator("xpath=ancestor::a")
      .getAttribute("href"),
    "https://github.com/studio/workbench/pull/84",
  );
  await page.getByText("21.4 °C").waitFor();
  await page.getByText("Renew the studio certificate").waitFor();
  const fresh = page.waitForResponse(
    (r) => r.url() === base + "/api/snapshot?fresh=1",
  );
  await page.getByLabel("Refresh dashboard").click();
  assert.equal((await fresh).status(), 200);
  for (const [width, height] of [
    [1280, 940],
    [768, 980],
    [390, 844],
    [320, 760],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    assert(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll("[role=region]")].every(
            (e) =>
              e.getBoundingClientRect().right <= innerWidth &&
              e.scrollWidth <= e.clientWidth + 1,
          ),
      ),
    );
    await screen("connections-" + width);
  }
  await page.getByLabel("Manage Home Assistant").click();
  const home = page.locator("#setting-homeassistant");
  await home.getByText("Disconnect").waitFor();
  assert.equal(await home.getByLabel("Credential").inputValue(), "");
  assert.match(
    await home.getByLabel("Entity IDs").inputValue(),
    /sensor.study/,
  );
  await screen("connections-edit");
  page.once("dialog", (dialog) => dialog.accept());
  await home.getByText("Disconnect").click();
  await home.getByText("Connect", { exact: true }).waitFor();
  await page.getByText("Open dashboard").click();
  await pulls.waitFor();
  assert.equal(
    await page.getByRole("region", { name: "Home Assistant" }).count(),
    0,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Connection search, validation, limited data, dashboard, refresh, re-edit and disconnect passed at four widths",
  );
} finally {
  child.kill();
  await browser.close();
}
