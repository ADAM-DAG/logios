import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { randomBytes } from "node:crypto";

export const home =
  process.env.LOGIOS_HOME || join(homedir(), ".local/share/logios");
if (
  resolve(home) === process.cwd() ||
  resolve(home).startsWith(process.cwd() + sep)
) {
  throw Error("Keep private data outside the repository");
}
mkdirSync(home, { recursive: true, mode: 0o700 });
export const randomKey = () => randomBytes(32).toString("hex");
export function issueTicket() {
  const token = randomKey();
  save("setup-ticket", { token, until: Date.now() + 60000 });
  return token;
}
export function save(name, value) {
  const file = join(home, name);
  const tmp = file + "." + randomKey();
  writeFileSync(tmp, JSON.stringify(value), { mode: 0o600, flag: "wx" });
  renameSync(tmp, file);
}
export function read(name, fallback) {
  try {
    return JSON.parse(readFileSync(join(home, name), "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return fallback;
  }
}
export function key() {
  const value = read("owner", null);
  if (!/^[a-f0-9]{64}$/.test(value)) throw Error("Missing owner key");
  return value;
}
export const state = read("settings.json", {
  plugins: {},
  subscriptions: [],
  drafts: {},
  status: {},
  devices: [],
});
export const persist = () => save("settings.json", state);
