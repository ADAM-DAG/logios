// Runs next to the prebuilt dashboard in the Mac and Linux ZIPs.
import { spawnSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";

process.chdir(import.meta.dirname);
process.umask(0o077);
const port = Number(process.env.LOGIOS_PORT || 8790);
const host = "127.0.0.1";
const base = "http://" + host + ":" + port;
process.env.HOST = host;
process.env.PORT = String(port);
process.env.LOGIOS_HOME ||= join(homedir(), ".local/share/logios-beta");

function install() {
  const stamp = "node_modules/.logios-runtime";
  const digest = createHash("sha256")
    .update(
      [process.platform, process.arch, process.versions.modules].join(":"),
    )
    .update(readFileSync("package.json"))
    .update(readFileSync("package-lock.json"))
    .digest("hex");
  if (existsSync(stamp) && readFileSync(stamp, "utf8") === digest) return;
  console.log("Installing Logios for the first time. Keep this window open.");
  const result = spawnSync(
    "npm",
    [
      "ci",
      "--omit=dev",
      "--include=optional",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--prefer-offline",
    ],
    { stdio: "inherit" },
  );
  if (result.status !== 0) {
    console.error(
      "Check your connection and free space, then run the launcher again.",
    );
    process.exit(1);
  }
  writeFileSync(stamp, digest);
}

async function start() {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("Invalid port");
  const { issueTicket, key, randomKey } = await import("./server/state.mjs");
  // Reserve the port during npm ci so two double-clicks cannot install at once.
  const guard = createServer((socket) => socket.destroy());
  try {
    guard.listen(port, host);
    await once(guard, "listening");
    install();
    await new Promise((resolve) => guard.close(resolve));
    const { server } = await import("./server/index.mjs");
    if (!server.listening) await once(server, "listening");
    console.log(
      "Logios is running. Leave this window open. Press Control-C to stop.",
    );
  } catch (error) {
    if (error.code !== "EADDRINUSE") throw error;
    // Only re-open a board that proves it belongs to this local profile.
    const challenge = randomKey();
    try {
      const expected = createHmac("sha256", key())
        .update("service-check:" + challenge)
        .digest("hex");
      const res = await fetch(base + "/api/health?challenge=" + challenge, {
        redirect: "error",
        signal: AbortSignal.timeout(2000),
      });
      if (!res.ok || (await res.json()).proof !== expected) throw Error();
    } catch {
      console.error(
        "Port " +
          port +
          " is busy. If Logios is installing, wait for that window. Otherwise set LOGIOS_PORT to a free port.",
      );
      process.exit(1);
    }
    console.log("Reopening your running Logios dashboard.");
  }
  // Keep the sign-in link out of process arguments and redirected logs on Linux.
  const terminal = process.platform === "linux";
  if (terminal && !process.stdout.isTTY && !process.env.LOGIOS_NO_BROWSER) {
    console.log("Run sh start.sh in a private terminal to get a sign-in link.");
    return;
  }
  const link = base + "/#ticket=" + issueTicket();
  if (process.env.LOGIOS_NO_BROWSER) return;
  if (
    terminal ||
    spawnSync("/usr/bin/open", [link], { stdio: "ignore" }).status !== 0
  )
    console.log(
      "Open this private link within one minute. Do not share it.\n" + link,
    );
}

start().catch(() => {
  console.error(
    "Logios could not start. Extract the entire ZIP into a writable folder and try again.",
  );
  process.exit(1);
});
