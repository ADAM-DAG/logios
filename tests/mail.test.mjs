import { test } from "node:test";
import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import tls from "node:tls";
import { randomUUID } from "node:crypto";

test("two TLS inboxes stay separate, verify SMTP without sending and disconnect independently", async (t) => {
  if (spawnSync("openssl", ["version"]).status !== 0)
    return t.skip("Needs OpenSSL");
  const dir = mkdtempSync(join(tmpdir(), "logios-mail-"));
  process.env.LOGIOS_HOME = dir;
  const keyfile = join(dir, "test.key");
  const cert = execFileSync(
    "openssl",
    [
      "req",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-x509",
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-keyout",
      keyfile,
    ],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const commands = [];
  const ports = new Map();
  // The second inbox has no plain-text part, so it exercises HTML conversion.
  const messages = [
    "Content-Type: text/plain\r\n\r\nHello inbox\r\n",
    "Content-Type: text/html; charset=utf-8\r\n\r\n<p>Tea &amp; <strong>coffee</strong></p>\r\n",
  ];
  for (const port of [993, 465]) {
    const server = tls
      .createServer({ key: readFileSync(keyfile), cert }, (socket) => {
        const send = (s) => socket.write(s + "\r\n");
        const lines = createInterface({ input: socket });
        socket.on("error", () => socket.destroy());
        if (port === 465) {
          send("220 localhost ESMTP");
          lines.on("line", (line) => {
            const cmd = line.split(" ")[0];
            commands.push(cmd);
            if (cmd === "EHLO") send("250-localhost\r\n250 AUTH PLAIN");
            else if (cmd === "AUTH") send("235 authenticated");
            else if (cmd === "QUIT") socket.end("221 bye\r\n");
            else send("500 Unsupported");
          });
          return;
        }
        send("* OK IMAP4rev1 ready");
        lines.on("line", (line) => {
          const [tag, cmd] = line.split(" ");
          commands.push(cmd);
          if (cmd === "CAPABILITY") send("* CAPABILITY IMAP4rev1");
          if (cmd === "LIST") send('* LIST (\\HasNoChildren) "/" "INBOX"');
          if (cmd === "EXAMINE") {
            send("* FLAGS (\\Seen)");
            send("* 1 EXISTS");
            send("* OK [UIDVALIDITY 13] valid");
          }
          if (cmd === "FETCH") {
            const mail =
              "Subject: Test\r\nFrom: Alex <alex@example.org>\r\n" + messages.shift();
            send(
              '* 1 FETCH (UID 42 FLAGS () ENVELOPE ("Wed, 10 Jun 2026 10:00:00 +0000" "Test" (("Alex" NIL "alex" "example.org")) NIL NIL NIL NIL NIL NIL NIL) BODY[]<0> {' +
                mail.length +
                "}\r\n" +
                mail +
                ")",
            );
          }
          send(
            tag +
              " OK " +
              (cmd === "EXAMINE" ? "[READ-ONLY] " : "") +
              cmd +
              " done",
          );
        });
      })
      .listen(0, "127.0.0.1");
    await once(server, "listening");
    ports.set(port, server.address().port);
    t.after(() => server.close());
  }
  // Keep the production TLS verification and mail clients, redirect only their sockets.
  const connect = tls.connect;
  t.mock.method(tls, "connect", (options, callback) => {
    const port = ports.get(Number(options.port));
    assert(port);
    return connect(
      {
        ...options,
        host: "127.0.0.1",
        servername: "localhost",
        ca: cert,
        port,
      },
      callback,
    );
  });
  const { collect, connectMail, disconnectMail, smtpFor } = await import(
    "../server/mail.mjs"
  );
  for (const user of ["a@example.org", "b@example.org"]) {
    await connectMail(
      { smtpHost: "127.0.0.1" },
      { host: "127.0.0.1", user, secret: randomUUID() },
    );
  }
  const { rows, mailboxes } = await collect();
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].id, rows[1].id);
  assert.match(rows[0].body, /Hello inbox/);
  assert.equal(rows[1].body.trim(), "Tea & coffee");
  assert.equal(rows[0].address, "alex@example.org");
  assert.equal(commands.filter((cmd) => cmd === "AUTH").length, 2);
  assert(!commands.includes("MAIL") && !commands.includes("STORE"));
  assert.equal(smtpFor(rows[0]).from, rows[0].mailbox);
  assert(disconnectMail(mailboxes[0].id));
  assert.equal(smtpFor(rows[0]), null);
  assert.equal((await collect()).rows.length, 1);
});
