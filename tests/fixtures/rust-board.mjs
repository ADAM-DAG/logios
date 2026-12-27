import { execFileSync, spawn } from "node:child_process";
import assert from "node:assert/strict";

export function fixtureBoard(env) {
  const build = execFileSync("cargo", [
    "test", "--no-run", "--locked", "--message-format=json",
    "--manifest-path", "backend/Cargo.toml",
  ], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  const runner = build.trim().split("\n").map((line) => JSON.parse(line))
    .find((event) => event.executable && event.profile.test)?.executable;
  assert(runner);
  return spawn(runner, ["--exact", "tests::fixture_server", "--ignored", "--nocapture"],
    { env, stdio: "inherit" });
}
