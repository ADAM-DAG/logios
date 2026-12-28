import { mkdirSync, statSync, readFileSync, writeFileSync, renameSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";
import { createHmac, randomBytes } from "node:crypto";
import { profileProtection } from "./profile.mjs";

const configured =
  process.env.LOGIOS_HOME || join(homedir(), ".local/share/logios");
if (!isAbsolute(configured)) throw Error("Use an absolute profile directory");
function outsideProject(path) {
  if (path === process.cwd() || path.startsWith(process.cwd() + sep))
    throw Error("Keep private data outside the repository");
  return path;
}
mkdirSync(outsideProject(resolve(configured)), { recursive: true, mode: 0o700 });
export const home = outsideProject(realpathSync(configured));
if ((statSync(home).mode & 0o077) !== 0)
  throw Error("Use a private profile directory with permissions 700");
export const randomKey = () => randomBytes(32).toString("hex");
export function ticketProof(token) {
  return createHmac("sha256", key()).update("ticket:" + token).digest("hex");
}
export function issueTicket() {
  const token = randomKey();
  save("setup-ticket", { proof: ticketProof(token), until: Date.now() + 60000 });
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
export const profile = profileProtection(home, read, save);
const migrate = profile.unlock(state);
export const persist = () => profile.saveSettings(state);
export function migrateProfile() {
  if (migrate) persist();
  profile.migratePrivate("web-push.json");
}
