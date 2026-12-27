import { localReport, peers } from "./telemetry.mjs";
import { writeFileSync, mkdirSync, renameSync } from "node:fs";
import { resolve, join, sep } from "node:path";
import { homedir } from "node:os";

const directory = resolve(
  process.env.LOGIOS_REPORT_DIR || join(homedir(), ".config/logios/reports"),
);
if (directory === process.cwd() || directory.startsWith(process.cwd() + sep))
  throw Error("Choose a directory outside the repository");
mkdirSync(directory, { recursive: true, mode: 0o700 });
const output = join(directory, "threads.json");
function report() {
  const data = localReport(process.env.LOGIOS_T3_DIR || join(homedir(), ".t3"));
  if (process.argv.includes("--tailscale")) {
    try {
      data.peers = peers();
    } catch {
      data.tailnetError = true;
    }
  }
  writeFileSync(output + ".new", JSON.stringify(data), { mode: 0o600 });
  renameSync(output + ".new", output);
}
report();
if (process.argv.includes("--watch")) setInterval(report, 60000);
