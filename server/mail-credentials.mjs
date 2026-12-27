// Same on-disk format as backend/src/mail_credentials.rs. Keep the existing
// Google OAuth grant separate from IMAP and SMTP passwords.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { home, read, save, state, persist, randomKey } from "./state.mjs";

const file = "mail-key.json";
const box = "mailPasswordV1";
function mailKey(create) {
  let key = read(file, null);
  if (create && key === null) {
    const settings = read("settings.json", {});
    const records = [
      ...(settings.accounts ?? []),
      settings.plugins?.mail,
      read("smtp.json", null),
    ];
    if (records.some((v) => v?.[box] != null || v?.smtp?.[box] != null))
      throw Error("Restore the original mail-key.json");
    key = randomKey();
    writeFileSync(join(home, file), JSON.stringify(key), {
      mode: 0o600,
      flag: "wx",
      flush: true,
    });
  }
  if (typeof key !== "string" || !/^[0-9a-f]{64}$/.test(key))
    throw Error("Missing or invalid mail-key.json");
  return Buffer.from(key, "hex");
}
function context(account, field) {
  return Buffer.from(
    JSON.stringify([box, field, account.host, account.user, account.from]),
  );
}
export function password(account, field) {
  if (account[field] != null) throw Error("Ambiguous mail credential");
  const data = Buffer.from(account[box], "base64url");
  if (data.length <= 28) throw Error("Missing mail credential");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    mailKey(false),
    data.subarray(0, 12),
  );
  decipher.setAAD(context(account, field));
  decipher.setAuthTag(data.subarray(-16));
  const dataBytes = Buffer.concat([
    decipher.update(data.subarray(12, -16)),
    decipher.final(),
  ]);
  const plain = JSON.parse(dataBytes.toString("utf8"));
  if (typeof plain !== "string" || !plain)
    throw Error("Invalid mail credential");
  return plain;
}
export function protect(account, field) {
  if (!account) return false;
  if (Object.hasOwn(account, box)) {
    password(account, field);
    return false;
  }
  if (account[field] == null) return false;
  if (typeof account[field] !== "string" || !account[field])
    throw Error("Invalid mail credential");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", mailKey(true), nonce);
  cipher.setAAD(context(account, field));
  account[box] = Buffer.concat([
    nonce,
    cipher.update(JSON.stringify(account[field])),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64url");
  delete account[field];
  return true;
}
export function migrateMail() {
  let changed = false;
  for (const account of [...(state.accounts ?? []), state.plugins?.mail]) {
    if (protect(account, "secret")) changed = true;
    if (protect(account?.smtp, "password")) changed = true;
  }
  const smtp = read("smtp.json", null);
  const legacy = protect(smtp, "password");
  if (changed) persist();
  if (legacy) save("smtp.json", smtp);
}
