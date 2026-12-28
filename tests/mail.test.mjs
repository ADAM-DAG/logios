import { test } from "node:test";
import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import tls from "node:tls";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { Hono } from "hono";
import { simpleParser } from "mailparser";

test("two TLS inboxes verify SMTP on setup and disconnect independently", async (t) => {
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
      ...(process.env.LOGIOS_RUST_BINARY ? [
        "-addext", "subjectAltName=IP:127.0.0.1",
        "-addext", "basicConstraints=critical,CA:FALSE",
      ] : []),
      "-keyout",
      keyfile,
    ],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const commands = [];
  const deliveries = [];
  const recipients = [];
  const richMessage = [
    "Subject: Test","From: Alex <alex@example.org>","To: a@example.org, colleague@example.org",
    "Cc: team@example.org","Message-ID: <original@example.org>",
    'Content-Type: multipart/mixed; boundary="sample"',"","--sample",
    "Content-Type: text/html; charset=utf-8","",
    '<p>Hello <strong>inbox</strong></p><img src="https://tracker.invalid/beacon"><script>window.unwanted=true</script>',
    "--sample","Content-Type: application/octet-stream",'Content-Disposition: attachment; filename="numbers.bin"',
    "Content-Transfer-Encoding: base64","","AAECA/8=","--sample--",""
  ].join("\r\n");
  let nextUid = 42;
  let rejectFirstLogin = !!process.env.LOGIOS_MAIL_UI;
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
          let data;
          send("220 localhost ESMTP");
          lines.on("line", (line) => {
            if (data) {
              if (line === ".") {
                deliveries.push(data.join("\r\n"));
                data = null;
                send("250 queued");
              } else data.push(line.replace(/^\.\./, "."));
              return;
            }
            const cmd = line.split(" ")[0];
            commands.push(cmd);
            if(cmd==="RCPT") recipients.push(line);
            if (cmd === "EHLO") send("250-localhost\r\n250 AUTH PLAIN");
            else if (cmd === "AUTH") send("235 authenticated");
            else if (cmd === "MAIL" || cmd === "RCPT") send("250 OK");
            else if (cmd === "DATA") {
              data = [];
              send("354 Start mail input");
            } else if (cmd === "NOOP") send("250 OK");
            else if (cmd === "QUIT") {
              // No more SMTP commands follow QUIT. Stop forwarding late TLS
              // shutdown events to readline once the exchange is complete.
              lines.close();
              socket.end("221 bye\r\n");
            } else send("500 Unsupported");
          });
          return;
        }
        let archive = false;
        let unavailable = false;
        let github = false;
        send("* OK IMAP4rev1 ready");
        lines.on("line", (line) => {
          const [tag, cmd] = line.split(" ");
          commands.push(cmd);
          if (process.env.LOGIOS_ASK_MAIL) {
            if (cmd==="LOGIN") unavailable=line.includes("b@example.org");
            // One of nine inboxes has more than a page of GitHub notifications.
            // Include seen messages and unrelated repositories from the same sender.
            if (cmd === "LOGIN") github = commands.includes("simulateGitHub") && line.includes("a@example.org");
            if (github && cmd === "SEARCH" && line.includes('"github"')) {
              assert(!line.includes("UNSEEN"));
              const [, first, last] = line.match(/SEARCH (\d+):(\d+)/);
              const ids = Array.from({length: +last - +first + 1}, (_, i) => +first + i);
              send("* SEARCH " + ids.join(" "));
              return send(tag + " OK SEARCH done");
            }
            if (!github && commands.includes("simulateGitHub") && cmd === "SEARCH" && line.includes('"github"')) {
              send("* SEARCH");
              return send(tag + " OK SEARCH done");
            }
            if (github && cmd === "FETCH") {
              for (const n of line.split("FETCH ")[1].split(" ")[0].split(",")) {
                const subject = n % 3 === 0 ? "[other/project] Update" : "[openai/codex] Review requested";
                const mail = "Subject: " + subject + " #" + n + "\r\nFrom: GitHub <notifications@github.com>\r\nMessage-ID: <test-"+n+"@example.org>\r\nContent-Type: text/plain\r\n\r\nTest notification\r\n";
                send("* "+n+" FETCH (UID "+(+n+41)+" FLAGS ("+(n%2?"\\Seen":"")+") RFC822.SIZE "+mail.length+" BODY[]<0> {"+mail.length+"}\r\n"+mail+")");
              }
              return send(tag + " OK FETCH done");
            }
            if (cmd==="LIST") send('* LIST (\\Archive) "/" "Archive"');
            if (cmd==="EXAMINE") {
              if (unavailable && line.includes("Archive") && commands.includes("simulateOffline"))
                return send(tag+" NO unavailable");
              archive=line.includes("Archive");
            }
            if (archive && cmd==="SEARCH") {
              const [,first,last]=line.match(/SEARCH (\d+):(\d+)/);
              const ids=Array.from({length:Number(last)-Number(first)+1},(_,i)=>Number(first)+i);
              send("* SEARCH "+ids.filter(id=>!line.includes("Ancient")||id===2).join(" "));
              return send(tag+" OK SEARCH done");
            }
            if (archive && (cmd==="FETCH"||cmd==="UID" && line.includes("FETCH"))) {
              const list=line.split("FETCH ")[1].split(" ")[0].split(",");
              for (const n of list) {
                const mail="Subject: "+(n==="2"?"Ancient invoice":"Archive item "+n)+"\r\nFrom: Alex <alex@example.org>\r\nMessage-ID: <a"+n+"@example.org>\r\nContent-Type: text/plain\r\n\r\nReference "+n+"\r\n";
                send("* "+n+" FETCH (UID "+n+" FLAGS () RFC822.SIZE "+mail.length+" BODY[]<0> {"+mail.length+"}\r\n"+mail+")");
              }
              return send(tag+" OK FETCH done");
            }
          }
          if (cmd === "LOGIN" && rejectFirstLogin) {
            rejectFirstLogin = false;
            return send(tag + " NO fixture unavailable");
          }
          if (cmd === "CAPABILITY") send("* CAPABILITY IMAP4rev1");
          if (cmd === "LIST") send('* LIST (\\HasNoChildren) "/" "INBOX"');
          if (cmd === "LIST" && process.env.LOGIOS_MAIL_DESK) {
            send('* LIST (\\Trash) "/" "Trash"');
            send('* LIST (\\Sent) "/" "Sent"');
          }
          if (cmd === "UID" && process.env.LOGIOS_MAIL_DESK) {
            if (line.includes("FETCH 42") && line.includes("BODY.PEEK[]")) {
              send('* 1 FETCH (UID 42 RFC822.SIZE '+richMessage.length+' BODY[]<0> {'+richMessage.length+'}\r\n'+richMessage+')');
            } else if (line.includes("FETCH 42")) {
              const header="Subject: Test\r\nFrom: Alex <alex@example.org>\r\n\r\n";
              send('* 1 FETCH (UID 42 BODY[HEADER] {'+header.length+'}\r\n'+header+')');
            } else if (line.includes('MOVE 42 "Trash"')) commands.push("MOVE");
          }
          if (cmd === "EXAMINE" || cmd === "SELECT") {
            send("* FLAGS (\\Seen)");
            send(archive ? "* 69 EXISTS" : github ? "* 11 EXISTS" : "* 1 EXISTS");
            send("* OK [UIDVALIDITY 13] valid");
          }
          if (cmd === "SEARCH") send("* SEARCH 1");
          if (cmd === "FETCH") {
            const mail = process.env.LOGIOS_MAIL_DESK ? richMessage :
              "Subject: Test\r\nFrom: Alex <alex@example.org>\r\nMessage-ID: <original@example.org>\r\n" +
              (messages.shift() ?? "Content-Type: text/plain\r\n\r\nUpdated inbox\r\n");
            send(
              '* 1 FETCH (UID ' + nextUid + ' FLAGS () RFC822.SIZE '+(process.env.LOGIOS_MAIL_DESK?richMessage.length+1:mail.length)+' ENVELOPE ("Wed, 10 Jun 2026 10:00:00 +0000" "Test" (("Alex" NIL "alex" "example.org")) NIL NIL NIL NIL NIL NIL NIL) BODY[]<0> {' +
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
  if (process.env.LOGIOS_RUST_BINARY) {
    const { nativeMail } = await import("./fixtures/rust-mail.mjs");
    return nativeMail(t, { dir, cert, ports, commands, deliveries, recipients, advance: () => nextUid++ });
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
  const { collect, connectMail, disconnectMail, smtpFor, attachMailAccess, mailAllowed } = await import(
    "../server/mail.mjs"
  );
  for (const user of ["a@example.org", "b@example.org"]) {
    await connectMail(
      { smtpHost: "127.0.0.1" },
      { host: "127.0.0.1", user, secret: randomUUID() },
    );
  }
  const stored = JSON.parse(readFileSync(join(dir,"settings.json")));
  assert(stored.accounts.every(a=>a.mailPasswordV1 && a.smtp.mailPasswordV1 && !a.secret && !a.smtp.password));
  const { rows, mailboxes } = await collect();
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].id, rows[1].id);
  assert.match(rows[0].body, /Hello inbox/);
  assert.equal(rows[1].body.trim(), "Tea & coffee");
  assert.equal(rows[0].address, "alex@example.org");
  assert.equal(commands.filter((cmd) => cmd === "AUTH").length, 2);
  assert(!commands.includes("MAIL") && !commands.includes("STORE"));
  assert.equal(smtpFor(rows[0]).from, rows[0].mailbox);
  await t.test("the preview requires explicit mail and account grants", async () => {
    const app = new Hono();
    attachMailAccess(app);
    const path = "/api/chat/access";
    const id = mailboxes[0].id;
    let policy = await (await app.request(path)).json();
    const save = (key, mode, revision = policy.revision) => app.request(path, {
      method: "PUT", body: JSON.stringify({ key, mode, revision }),
      headers: { "content-type": "application/json" },
    });
    assert.equal(mailAllowed(id, false), false);
    assert(policy.entries.every(e => e.mode === "ask"));
    for (const key of ["read", "account-" + id]) {
      policy = await (await save(key, "allow")).json();
    }
    assert.equal(mailAllowed(id, false), true);
    assert.equal(mailAllowed(id, true), false);
    assert.equal(mailAllowed(mailboxes[1].id, false), false);
    assert.equal((await save("draft", "allow", null)).status, 409);
    assert.equal((await save("unknown", "allow")).status, 409);
    policy = await (await save("draft", "allow")).json();
    assert.equal(mailAllowed(id, true), true);
    await save("read", "ask");
    assert.equal(mailAllowed(id, true), false);
  });
  await t.test("a stale phone reply never overwrites an existing draft", async () => {
    const { state } = await import("../server/state.mjs");
    const { saveReply } = await import("../server/drafts.mjs");
    const app = new Hono();
    app.post("/reply", c => saveReply(c, rows[0]));
    const save = (path, body) => app.request(path, {
      method: "POST", body: JSON.stringify({ body }),
      headers: { "content-type": "application/json" },
    });
    const first = await (await save("/reply?view=phone", "First draft")).json();
    assert.equal(first.draft.text, "First draft");
    assert.equal((await save("/reply?view=phone", "Stale edit")).status, 409);
    assert.equal(state.drafts[rows[0].id].base, first.draft.base);
    assert.equal((await save("/reply", "Desktop edit")).status, 200);
    assert.equal(state.drafts[rows[0].id].text, "Desktop edit");
  });
  await t.test(
    "only a trusted signature sends one threaded reply over TLS",
    async () => {
      const { state, save } = await import("../server/state.mjs");
      const { attachDrafts, replyDraft } = await import("../server/drafts.mjs");
      const app = new Hono();
      attachDrafts(app);
      const post = (path, input) =>
        app.request("/api/mail/" + path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(input),
        });
      const { publicKey, privateKey } = generateKeyPairSync("ec", {
        namedCurve: "prime256v1",
      });
      const key = publicKey
        .export({ type: "spki", format: "der" })
        .toString("base64");
      const { id: device, trusted } = await (
        await post("device", { key })
      ).json();
      assert.equal(trusted, false);
      const invalid = { ...rows[0], messageId: "<a@b>\r\nOther: value" };
      assert.equal(replyDraft(invalid, "draft").inReplyTo, undefined);
      const draft = replyDraft({ ...rows[0], subject: "Re: Test" }, "draft");
      state.drafts[draft.id] = draft;
      const body = "Confirmed, thank you. Café at noon.";
      const signedAt = Date.now();
      const message = [
        "logios-draft-v1",
        "send",
        draft.id,
        draft.base,
        createHash("sha256").update(body).digest("hex"),
        signedAt,
      ].join("\n");
      const input = {
        action: "send",
        device,
        body,
        signedAt,
        base: draft.base,
        signature: sign("sha256", Buffer.from(message), privateKey).toString(
          "base64",
        ),
      };
      const path = "drafts/" + draft.id;
      assert.equal((await post(path, input)).status, 403);
      assert.equal(deliveries.length, 0);
      save("trusted", device);
      assert.equal((await post(path, input)).status, 200);
      assert.equal(state.status[draft.id], "waiting");
      assert.equal((await post(path, input)).status, 403);
      assert.equal(deliveries.length, 1);
      const mail = await simpleParser(deliveries[0]);
      assert.equal(mail.from.value[0].address, "a@example.org");
      assert.equal(mail.to.value[0].address, "alex@example.org");
      assert.equal(mail.subject, "Re: Test");
      assert.equal(mail.inReplyTo, "<original@example.org>");
      assert.equal(mail.references, "<original@example.org>");
      assert.equal(mail.text.trim(), body);
    },
  );
  assert(disconnectMail(mailboxes[0].id));
  assert.equal(smtpFor(rows[0]), null);
  assert.equal((await collect()).rows.length, 1);
});
