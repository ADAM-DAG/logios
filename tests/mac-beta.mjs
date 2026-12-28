// Exercise the exact launcher and pinned runtime from a locally built ZIP.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";

const root = mkdtempSync(join(tmpdir(), "Logios beta test "));
mkdirSync("build", { recursive: true });
execFileSync("unzip", ["-q", process.argv[2], "-d", root]);
const cwd = join(root, "Logios");
const linux = existsSync(join(cwd, "start.sh"));
const launcher = join(cwd, linux ? "start.sh" : "Start Logios.command");
const label = linux ? "Linux beta" : "Mac beta";
const binary = join(cwd, "Logios Files/logios");
const standalone = existsSync(binary);
const modules = join(cwd, "Logios Files/node_modules");
assert(!existsSync(modules));
const occupied = createServer((_, res) => res.end('{"ok":true}'));
occupied.listen(0, "127.0.0.1");
await once(occupied, "listening");
const port = String(occupied.address().port);
const base = "http://127.0.0.1:" + port;
const home = join(root, "profile");
const ticket = join(home, "setup-ticket");
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  LOGIOS_HOME: home,
  LOGIOS_PORT: port,
  LOGIOS_NO_BROWSER: "1",
  ...(process.env.npm_config_cache
    ? { npm_config_cache: process.env.npm_config_cache }
    : {}),
};
if (standalone) {
  // Ensure the launcher cannot fall back to a globally installed JS runtime.
  const path = join(root, "bin");
  mkdirSync(path);
  for (const program of ["sh", "dirname", "chmod", "vm_stat"]) {
    const source =
      program === "sh" || program === "chmod" ? "/bin/" : "/usr/bin/";
    if (existsSync(source + program))
      symlinkSync(source + program, join(path, program));
  }
  env.PATH = path;
  env.HOME = root;
  env.npm_config_offline = "true";
}
const browser = await chromium.launch({ channel: "chrome" });
let child;
let output = "";
const launch = () => {
  const proc = spawn(linux ? "sh" : launcher, linux ? [launcher] : [], {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  proc.stdout.on("data", (chunk) => {
    output += chunk;
  });
  proc.stderr.on("data", (chunk) => {
    output += chunk;
  });
  return proc;
};
async function stop() {
  if (!child || child.exitCode !== null || child.signalCode) return;
  const exited = once(child, "exit");
  child.kill("SIGINT");
  await exited;
}
async function start() {
  output = "";
  const start = performance.now();
  child = launch();
  for (let i = 0; i < 1200 && child.exitCode === null; i++) {
    if (existsSync(ticket) && JSON.parse(readFileSync(ticket))) {
      console.log("Ready in", Math.round(performance.now() - start), "ms");
      return;
    }
    await delay(50);
  }
  throw Error("The launcher failed to produce a sign-in ticket");
}
try {
  assert.equal((await once(launch(), "exit"))[0], 1);
  assert(!existsSync(ticket));
  assert(!existsSync(modules));
  await new Promise((resolve) => occupied.close(resolve));
  await start();
  assert(!existsSync(join(modules, "vite")));
  assert(!existsSync(join(modules, "lucide-react")));
  if (standalone) assert(!existsSync(modules));
  else assert(existsSync(join(modules, "hono")));
  const stamp = standalone ? binary : join(modules, ".logios-runtime");
  const installed = statSync(stamp).mtimeMs;
  const page = await browser.newPage({
    viewport: { width: 1280, height: 840 },
  });
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.name));
  async function signIn() {
    const pending = JSON.parse(readFileSync(ticket));
    assert.match(pending.proof, /^[a-f0-9]{64}$/);
    assert(!("token" in pending) && !output.includes("#ticket="));
    // The launcher stores only a proof. Obtain a fresh test link through the
    // compatible CLI against this disposable profile, never from stdout logs.
    const token = execFileSync(process.execPath, ["server/key.mjs", "ticket"],
      { env, encoding: "utf8" }).trim();
    assert(!readFileSync(ticket, "utf8").includes(token));
    const login = page.waitForResponse(
      (response) => response.url() === base + "/api/login",
    );
    await page.goto(base + "/#ticket=" + token);
    assert.equal((await login).status(), 200);
    assert.equal(new URL(page.url()).hash, "");
    assert.equal(
      (
        await page.request.post(base + "/api/login", {
          data: { ticket: token },
        })
      ).status(),
      401,
    );
  }
  await signIn();
  const note = page.getByLabel("Quick note text");
  await note.waitFor();
  await page.locator("[data-splash]").waitFor({ state: "detached" });
  await page.screenshot({
    path: linux ? "build/linux-home.png" : "build/beta-home.png",
    animations: "disabled",
  });
  const asset = await page.locator('script[type="module"]').getAttribute("src");
  const request = await page.request.get(base + asset, {
    headers: { "Accept-Encoding": "gzip" },
  });
  assert.match(request.headers()["cache-control"], /immutable/);
  assert.equal(request.headers()["content-encoding"], "gzip");
  for (const path of ["/", "/api/snapshot", "/assets/missing-12345678.js"]) {
    const response = await page.request.get(base + path);
    assert.equal(response.headers()["cache-control"], "no-store");
  }
  const search = page.getByRole("button", { name: "Search and commands" });
  await search.focus();
  await search.press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.waitForFunction(
    () =>
      document.activeElement?.getAttribute("aria-label") ===
      "Search and commands",
  );
  await page.getByRole("tab", { name: /^Mail/ }).click();
  await page.getByText("Connect your inbox", { exact: true }).waitFor();
  await page.getByRole("tab", { name: "Home" }).click();
  await note.fill(label);
  await page.getByText("Pin", { exact: true }).click();
  const widget = page.getByAltText(label, { exact: true });
  await widget.waitFor();
  await page.waitForFunction(
    (label) =>
      Array.from(document.images).some(
        (img) => img.alt === label && img.naturalWidth > 0,
      ),
    label,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: linux ? "build/linux-phone.png" : "build/beta-phone.png",
    animations: "disabled",
  });
  await page.getByLabel("Services", { exact: true }).click();
  await page.getByText("Your services", { exact: true }).waitFor();
  assert(
    !(await page.locator("body").textContent()).includes("python3 logios.py"),
  );
  await page.getByText("Sign out", { exact: true }).click();
  await page.getByLabel("Access key").waitFor();
  await page
    .getByText(linux ? "sh start.sh" : "Double-click Start Logios.command")
    .waitFor();
  if (linux) {
    assert(
      !(await page.locator("body").textContent()).includes(
        "Start Logios.command",
      ),
    );
    await page.screenshot({
      path: "build/linux-sign-in.png",
      animations: "disabled",
    });
  }
  if (linux && process.platform === "linux") {
    // A second launch under a log collector must not issue or print a ticket.
    delete env.LOGIOS_NO_BROWSER;
    output = "";
    assert.equal((await once(launch(), "close"))[0], 0);
    assert(output.includes("private terminal"));
    assert(!output.includes("#ticket="));
    assert.equal(JSON.parse(readFileSync(ticket)), null);
    env.LOGIOS_NO_BROWSER = "1";
  }
  assert.equal((await once(launch(), "exit"))[0], 0);
  await signIn();
  await widget.waitFor();
  await stop();
  env.npm_config_offline = "true";
  await start();
  assert.equal(statSync(stamp).mtimeMs, installed);
  await signIn();
  await widget.waitFor();
  assert.deepEqual(errors, []);
  console.log(
    label +
      (standalone ? " standalone" : "") +
      " passed first use, duplicate launch, offline relaunch, widget persistence and navigation",
  );
} finally {
  if (occupied.listening) occupied.close();
  await stop();
  await browser.close();
}
