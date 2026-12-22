import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createPrivateKey } from "node:crypto";
import { home, save } from "./state.mjs";

const [name] = process.argv.slice(2);
try {
  const data = readFileSync(0);
  if (name === "apns.p8") {
    if (createPrivateKey(data).asymmetricKeyType !== "ec") throw Error();
    writeFileSync(join(home, name), data, { mode: 0o600 });
  } else {
    const settings = JSON.parse(data);
    const fields = {
      "apns.json": ["team", "keyId", "bundle"],
      "smtp.json": ["host", "from", "user", "password"],
    }[name];
    if (
      !fields?.every(
        (k) => typeof settings[k] === "string" && settings[k].length > 0,
      )
    )
      throw Error();
    save(name, settings);
  }
} catch {
  console.error("Invalid private configuration.");
  process.exitCode = 1;
}
