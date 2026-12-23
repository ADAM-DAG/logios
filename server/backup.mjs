import { save } from "./state.mjs";
import { inspect, managed } from "./plugins.mjs";

const latest = Number(process.argv[2]);
if (!Number.isSafeInteger(latest) || latest < 1 || latest > Date.now() + 300000)
  throw Error("Invalid snapshot time");
const volumes = Number(process.argv[3]);
if (!Number.isSafeInteger(volumes) || volumes < 1)
  throw Error("Invalid stack volume count");
save("stack-backup", { latest, volumes });
const services = process.argv
  .slice(4)
  .filter((id) => Object.hasOwn(managed, id));
const board = await fetch("http://127.0.0.1:8787/api/health", {
  signal: AbortSignal.timeout(4000),
});
const checks = await Promise.all(
  services.map((id) => inspect(id, managed[id], true)),
);
if (!board.ok || checks.some((s) => s.status !== "up")) process.exitCode = 1;
