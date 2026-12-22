import { readThreads } from "./t3.mjs";
import { writeFileSync, mkdirSync, renameSync } from "node:fs";
import { resolve, join, sep } from "node:path";
import { homedir } from "node:os";

const directory = resolve(
  process.env.LOGIOS_REPORT_DIR || join(homedir(), ".config/logios/reports"),
);
if (directory === process.cwd() || directory.startsWith(process.cwd() + sep))
  throw Error("Choose a directory outside the repository");
mkdirSync(directory, { recursive: true, mode: 0o700 });
const { threads, startedToday, settledTotal, startedByDay } = readThreads(
  process.env.LOGIOS_T3_DIR || join(homedir(), ".t3"),
  "server",
);
const output = join(directory, "threads.json");
writeFileSync(
  output + ".new",
  JSON.stringify({
    at: Date.now(),
    threads,
    startedToday,
    settledTotal,
    startedByDay,
  }),
  { mode: 0o600 },
);
renameSync(output + ".new", output);
