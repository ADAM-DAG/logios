import { chromium } from "playwright-core";
import { fixtureBoard } from "./fixtures/rust-board.mjs";
import { fork, spawnSync, execFileSync } from "node:child_process";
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
  LOGIOS_RUST_BINARY: process.env.LOGIOS_RUST_BINARY ||
    join(process.cwd(), "backend/target/release/logios"),
};
const base = "http://127.0.0.1:" + env.PORT;
port.close();
mkdirSync("build", { recursive: true });
const browser = await chromium.launch(
  process.platform === "darwin" ? { channel: "chrome" } : {},
);
const providers = fork("./tests/fixtures/provider-http.mjs");
env.LOGIOS_TEST_FIXTURES = String((await once(providers, "message"))[0]);
const child = fixtureBoard(env);
try {
  for (let n = 0; n < 80; n++) {
    if (await fetch(base + "/api/health").catch(() => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const key = execFileSync(env.LOGIOS_RUST_BINARY, ["key"], {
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
    assert.equal((await reply).status(), status, id);
  };
  const screen = async (name) => {
    await page.screenshot({
      path: "build/" + name + ".png",
      animations: "disabled",
    });
  };
  await page.getByLabel("Service category").selectOption("Productivity");
  assert.equal(
    await page
      .locator('[id^="setting-"] button[aria-expanded]')
      .first()
      .evaluate((e) => e.closest("[id]").id),
    "setting-enkrio",
  );
  const enkrio = page.locator("#setting-enkrio");
  await enkrio.locator("button").first().click();
  await enkrio.getByText("Explore Enkrio").waitFor();
  await page.getByLabel("Service category").selectOption("All");
  await screen("hub-settings");
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector("main").scrollWidth <= innerWidth,
      ),
    );
    await screen("hub-settings-" + width);
    assert(
      await page
        .locator("h1")
        .first()
        .evaluate((h) => h.getBoundingClientRect().height < 40),
    );
  }
  await page.setViewportSize({ width: 1280, height: 940 });
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          window.copiedText = text;
        },
      },
    }),
  );
  await enkrio.getByLabel("Credential").fill(secret);
  await enkrio.getByText("Copy agent instructions").click();
  await enkrio.getByText("Instructions copied").waitFor();
  const instructions = await page.evaluate(() => window.copiedText);
  assert(
    instructions.includes("catalog enkrio") &&
      instructions.includes("--preview --port " + env.PORT) &&
      !instructions.includes(secret),
  );
  await enkrio.locator("button").first().click();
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
  await page.getByText(/2 reachable · 1 partial/).waitFor();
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
  await home.locator('button[data-active="false"][aria-expanded="false"]').waitFor();
  await page.getByText("Open dashboard").click();
  await pulls.waitFor();
  assert.equal(
    await page.getByRole("region", { name: "Home Assistant" }).count(),
    0,
  );
  const agent = (args, input, ok = true) => {
    const cmd = spawnSync(
      "python3",
      [
        "logios.py",
        "agent",
        "services",
        ...args.split(" "),
        "--preview",
        "--port",
        env.PORT,
      ],
      { env, input: input ? JSON.stringify(input) : "", encoding: "utf8" },
    );
    assert(
      !cmd.stdout.includes(secret) &&
        !cmd.stderr.includes(secret) &&
        !cmd.stdout.includes("not-for-the-board"),
    );
    const data = JSON.parse(cmd.stdout);
    assert.equal(cmd.status, ok ? 0 : 1, cmd.stdout);
    assert.equal(data.ok, ok);
    return data;
  };
  const ids = () => agent("list").services.map((s) => s.id);
  const repo = { url: "https://git.example.org", repo: "studio/workbench" };
  agent("test gitea --replace github", repo);
  assert.deepEqual(ids().sort(), ["github", "vikunja"]);
  agent(
    "save gitea --replace github",
    { ...repo, repo: "studio/missing" },
    false,
  );
  assert.deepEqual(ids().sort(), ["github", "vikunja"]);
  agent("save gitea --replace github", repo);
  agent("save restic --replace vikunja", { hours: 24 }, false);
  agent("save restic", { hours: 24 });
  agent("report restic", [
    { time: new Date().toISOString(), hostname: "not-for-the-board" },
  ]);
  agent("report restic", [{ time: "2021-01-01T00:00:00Z" }], false);
  agent("save kuma", { url: "https://status.example.org/status/home" });
  agent("save proxmox", {
    url: "https://pve.example.org",
    secret,
    tokenId: "test@pve!board",
  });
  agent("save custom-docs", {
    name: "Handbook",
    url: "https://docs.example.org",
  });
  agent("hide custom-docs");
  assert.equal(
    agent("list").services.find((s) => s.id === "custom-docs").visible,
    false,
  );
  agent("show custom-docs");
  agent("save custom-check", {
    name: "Media",
    mode: "health",
    url: "https://media.example.org/status",
  });
  agent("remove custom-check");
  assert(!ids().includes("custom-check"));
  await page.getByLabel("Manage Vikunja").click();
  const vik = page.locator("#setting-vikunja");
  await vik.getByLabel("Provider").selectOption("enkrio");
  await vik.getByLabel("Credential").fill("invalid");
  await vik.getByText("Test and replace").click();
  await vik.getByRole("alert").waitFor();
  assert(ids().includes("vikunja"));
  const connector = "ekc_" + randomBytes(32).toString("base64url");
  await vik.getByLabel("Credential").fill(connector);
  await vik.getByText("Test and replace").click();
  await enkrio.getByText("Connected", { exact: true }).waitFor();
  assert(!ids().includes("vikunja"));
  await page.getByText("+ Custom", { exact: true }).click();
  const custom = page.locator("#setting-custom");
  await custom.getByText("Import plugin template").click();
  const plugin = {
    format: "logios-plugin-v1",
    name: "Media library",
    mode: "json",
    auth: "none",
    fields: "Running = stats.running",
  };
  for (const extra of [{url: "https://example.invalid"}, {secret: "fixture"}, {code: "unsupported"}]) {
    await custom.getByLabel("Plugin JSON").fill(JSON.stringify({...plugin, ...extra}));
    await custom.getByText("Load template", {exact: true}).click();
    await custom.getByText(/Invalid template/).waitFor();
  }
  await custom.getByLabel("Plugin JSON").fill(JSON.stringify(plugin));
  await custom.getByText("Load template", {exact: true}).click();
  assert.equal(await custom.getByLabel("Service name").inputValue(), plugin.name);
  assert.equal(await custom.getByLabel("Connection type").inputValue(), "json");
  assert.equal(await custom.getByLabel("Service URL").inputValue(), "");
  assert.equal(await custom.getByLabel("One value per line").inputValue(), plugin.fields);
  await custom.getByLabel("One value per line").fill("");
  await custom.getByText("Import plugin template").click();
  await custom.getByLabel("Service URL").fill("https://media.example.org");
  await custom.getByLabel("Connection type").selectOption("json");
  await custom.getByLabel("Check URL").fill("https://media.example.org/status");
  const paths = agent("discover custom", {
    url: "https://media.example.org/status",
    name: "Media",
  }).paths;
  assert.deepEqual(paths, ["stats.running", "stats.queue"]);
  await custom.getByText("Find fields").click();
  await custom.getByText("stats.running", { exact: true }).click();
  await custom.getByText("stats.queue", { exact: true }).click();
  assert.equal(
    await custom.getByLabel("One value per line").inputValue(),
    "Running = stats.running\nQueue = stats.queue",
  );
  await screen("hub-custom");
  await submit(custom, "custom", 200);
  await page.getByText("Media library", { exact: true }).first().click();
  const savedCard = page.locator('[id^="setting-custom-"]').filter({hasText: "Media library"}).first();
  await savedCard.getByText("Share plugin template").click();
  assert.deepEqual(JSON.parse(await savedCard.getByLabel("Plugin JSON").inputValue()), {
    ...plugin, fields: "Running = stats.running\nQueue = stats.queue",
  });
  await page.getByText("Open dashboard").click();
  await page.getByText("2 of 3 steps").waitFor();
  await page.getByText("Add weekly backup checks").waitFor();
  await page.getByText("99.61% · 24h").waitFor();
  await page.getByText("1 / 2 running", { exact: true }).waitFor();
  await page.getByText("On time", { exact: true }).waitFor();
  await page
    .getByRole("region", { name: "Media library" })
    .getByText("Running", { exact: true })
    .waitFor();
  const snap = await (await page.request.get(base + "/api/snapshot")).json();
  assert(!snap.overview.services.some((s) => s.id === "custom-docs"));
  assert(snap.overview.panels["custom-docs"].shortcut);
  for (const resource of ["snapshot", "services"]) {
    const text = await (
      await page.request.get(base + "/api/" + resource)
    ).text();
    assert(
      ![connector, secret, "not-for-the-board"].some((x) => text.includes(x)),
    );
  }
  for (const [width, height, file] of [
    [1280, 950, "hub"],
    [390, 844, "hub-phone"],
    [320, 760, "hub-small"],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(350);
    await screen(file);
    assert(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll("[role=region]")].every(
            (e) =>
              e.scrollWidth <= e.clientWidth + 1 &&
              e.getBoundingClientRect().right <= innerWidth,
          ),
      ),
    );
  }
  await page.getByLabel("Manage Media library").click();
  assert.equal(
    await page.getByLabel("Service name").inputValue(),
    "Media library",
  );
  await page.getByLabel("Service name").fill("Cinema");
  const edited = agent("list").services.find(
    (s) => s.name === "Media library",
  ).id;
  await submit(page.locator("#setting-" + edited), edited, 200);
  await page.getByText("Cinema", { exact: true }).first().waitFor();
  assert.equal(
    agent("list").services.find((s) => s.id === edited).name,
    "Cinema",
  );
  const restic = page.locator("#setting-restic");
  await restic.locator("button").first().click();
  const upload = (payload) =>
    restic.locator('input[type="file"]').setInputFiles({
      name: "snapshots.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(payload)),
    });
  await upload([{ time: "not-a-time" }]);
  await restic.getByRole("alert").waitFor();
  assert.equal(
    await restic.locator("form").evaluate((form) => form.checkValidity()),
    false,
  );
  await upload([
    {
      time: new Date().toISOString(),
      hostname: "not-for-the-board",
      paths: ["not-for-the-board"],
    },
  ]);
  await restic.getByText(/Latest snapshot ·/).waitFor();
  const report = page.waitForRequest(
    (r) => r.method() === "PUT" && r.url() === base + "/api/services/restic",
  );
  await restic.getByText("Save Restic").click();
  assert.deepEqual(Object.keys((await report).postDataJSON()).sort(), [
    "hours",
    "latest",
  ]);
  await restic.locator("button[aria-expanded=false]").waitFor();
  const gitea = page.locator("#setting-gitea");
  await gitea.locator("button").first().click();
  await gitea.getByLabel("Provider").selectOption("custom");
  await gitea.getByLabel("Service name").fill("My Git server");
  await gitea.getByLabel("Service URL").fill("https://git.example.org");
  await gitea.getByText("Replace with shortcut").click();
  await page.getByText("My Git server", { exact: true }).first().waitFor();
  assert(!ids().includes("gitea"));
  assert.deepEqual(errors, []);
  console.log(
    "Connection search, validation, limited data, dashboard, refresh, re-edit and disconnect passed at four widths",
  );
} finally {
  child.kill();
  providers.kill();
  await browser.close();
}
