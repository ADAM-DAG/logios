import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  statSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const binary = process.env.LOGIOS_RUST_BINARY;
const home = () => mkdtempSync(join(tmpdir(), "logios-cred-"));
const dir = home();
process.env.LOGIOS_HOME = dir;
const file = (name) => join(dir, name);
const save = (name, data) =>
  writeFileSync(file(name), JSON.stringify(data), { mode: 0o600 });
const read = (name) => JSON.parse(readFileSync(file(name)));
const incoming = randomUUID() + "📬",
  outgoing = randomUUID();
const smtp = {
  host: "smtp.example.org",
  user: "work@example.org",
  from: "work@example.org",
  password: outgoing,
};
const account = {
  host: "imap.example.org",
  user: smtp.user,
  secret: incoming,
  smtp,
};
const settings = {
  plugins: { mail: account },
  accounts: [account, { ...account, user: "home@example.org", smtp: null }],
  drafts: { a: { text: "keep" } },
};

function checked() {
  for (const name of ["mail-key.json", "settings.json", "smtp.json"]) {
    assert.equal(statSync(file(name)).mode & 0o777, 0o600);
    const raw = readFileSync(file(name), "utf8");
    for (const text of [incoming, outgoing]) assert(!raw.includes(text));
  }
  const current = read("settings.json");
  assert.deepEqual(current.drafts, settings.drafts);
  const credentials = [
    current.plugins.mail,
    current.accounts[0],
    current.accounts[1],
    current.accounts[0].smtp,
    current.plugins.mail.smtp,
    read("smtp.json"),
  ];
  assert(
    credentials.every((c) => c.mailPasswordV1 && !c.secret && !c.password),
  );
  assert.equal(
    new Set(credentials.map((c) => c.mailPasswordV1)).size,
    credentials.length,
  );
  return current;
}
function migrateNode() {
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      'import {migrateMail} from "./server/mail-credentials.mjs"; migrateMail()',
    ],
    { env: { PATH: process.env.PATH, LOGIOS_HOME: dir } },
  );
  assert.equal(result.status, 0);
}
async function boot(directory) {
  const child = spawn(binary, ["companion"], {
    env: { PATH: process.env.PATH, LOGIOS_HOME: directory },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const exited = once(child, "exit");
  try {
    return await Promise.race([
      once(child.stdout, "data").then(() => true),
      exited.then(() => false),
    ]);
  } finally {
    child.stdin.end();
    await exited;
  }
}
test("mail credential migration keeps separate passwords, rejects switched hosts and is idempotent", async () => {
  save("settings.json", settings);
  save("smtp.json", smtp);
  migrateNode();
  const current = checked();
  const { password } = await import("../server/mail-credentials.mjs");
  const acc = current.accounts[0];
  assert(password(acc, "secret") === incoming);
  assert(password(acc.smtp, "password") === outgoing);
  assert.throws(() =>
    password({ ...acc, host: "different.example.org" }, "secret"),
  );
  assert.throws(() => password({ ...acc, secret: "extra" }, "secret"));
  migrateNode();
  assert.deepEqual(read("settings.json"), current);
  if (binary) {
    assert(await boot(dir));
    assert.deepEqual(checked(), current);
  }
});

test(
  "Rust startup migrates old files, survives restart and refuses invalid or missing keys",
  { skip: !binary },
  async () => {
    save("settings.json", settings);
    save("smtp.json", smtp);
    assert(await boot(dir));
    const current = checked();
    const { password } = await import("../server/mail-credentials.mjs");
    assert(password(current.accounts[0], "secret") === incoming);
    assert(password(current.plugins.mail.smtp, "password") === outgoing);
    assert(password(read("smtp.json"), "password") === outgoing);
    assert(await boot(dir));
    assert.deepEqual(checked(), current);
    const r = spawnSync(binary, ["provision", "smtp.json"], {
      input: JSON.stringify(smtp),
      env: { PATH: process.env.PATH, LOGIOS_HOME: dir },
    });
    assert.equal(r.status, 0);
    assert(password(read("smtp.json"), "password") === outgoing);
    const other = home();
    const mixed = structuredClone(current);
    mixed.accounts.unshift(account);
    writeFileSync(join(other, "settings.json"), JSON.stringify(mixed), {
      mode: 0o600,
    });
    assert.equal(await boot(other), false);
    assert(!existsSync(join(other, "mail-key.json")));
    const changed = structuredClone(current);
    changed.accounts[0].smtp.host = "different.example.org";
    save("settings.json", changed);
    assert.equal(await boot(dir), false);
    assert.deepEqual(read("settings.json"), changed);
  },
);
