// The small download installs runtime dependencies on its first start.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { launch } from "./dashboard.mjs";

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

launch(install);
