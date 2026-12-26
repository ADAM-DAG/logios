import { fixtureBoard } from "./rust-board.mjs";
import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { execFileSync } from "node:child_process";
import { randomUUID, generateKeyPairSync, createHash, sign, X509Certificate } from "node:crypto";
import { simpleParser } from "mailparser";
import assert from "node:assert/strict";

export async function nativeMail(t, { dir, cert, ports, commands, deliveries }) {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const PORT = String(socket.address().port);
  const env = {
    PATH: process.env.PATH, PORT, LOGIOS_HOME: dir,
    LOGIOS_TEST_FIXTURES: PORT,
    LOGIOS_TEST_CERT: new X509Certificate(cert).raw.toString("base64"),
    LOGIOS_TEST_IMAP: String(ports.get(993)),
    LOGIOS_TEST_SMTP: String(ports.get(465)),
  };
  await new Promise((resolve) => socket.close(resolve));
  const child = fixtureBoard(env);
  t.after(() => child.kill());
  const base = "http://127.0.0.1:" + PORT + "/api/";
  for (let i = 0; i < 80; i++) {
    if (await fetch(base + "health").catch(() => false)) break;
    await delay(50);
  }
  const run = (...args) => execFileSync(process.env.LOGIOS_RUST_BINARY, args, { env, encoding: "utf8" }).trim();
  const authorization = "Bearer " + run("key");
  const call = (path, data, method) => fetch(base + path, {
    method: method || (data ? "POST" : "GET"),
    headers: { authorization },
    body: data ? JSON.stringify(data) : undefined,
  });
  const host = "127.0.0.1";
  if (process.env.LOGIOS_MAIL_UI) {
    await inboxSetup(base, run, host, call);
    assert.equal(deliveries.length, 0);
    assert(!commands.includes("MAIL") && !commands.includes("STORE"));
    return;
  }
  for (const user of ["a@example.org", "b@example.org"]) {
    const response = await call("services/mail", {
      host, smtpHost: host, user, secret: randomUUID(),
    }, "PUT");
    assert.equal(response.status, 200, "Connect both TLS services");
  }
  const duplicate = { host, user: "a@example.org", secret: randomUUID() };
  assert.equal((await call("services/mail", { ...duplicate, createOnly: true }, "PUT")).status, 409);
  assert.equal((await call("services/mail", { ...duplicate, updateId: "stale" }, "PUT")).status, 409);
  const snapshot = async () => (await (await call("snapshot")).json()).mails;
  const rows = await snapshot();
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].id, rows[1].id);
  assert.match(rows[0].body, /Hello inbox/);
  assert.equal(rows[1].body.trim(), "Tea & coffee");
  assert.equal(rows[0].address, "alex@example.org");
  assert.equal(commands.filter((cmd) => cmd === "AUTH").length, 2);
  assert(!commands.includes("MAIL") && !commands.includes("STORE"));
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const key = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const { id: device } = await (await call("mail/device", { key })).json();
  const { draft } = await (await call("mail/" + rows[0].id + "/draft", { body: "First draft" })).json();
  const body = "Confirmed, thank you. Café at noon.";
  const signedAt = Date.now();
  const bytes = ["logios-draft-v1", "send", draft.id, draft.base,
    createHash("sha256").update(body).digest("hex"), signedAt].join("\n");
  const input = {
    device, action: "send", base: draft.base, signedAt, body,
    signature: sign("sha256", Buffer.from(bytes), privateKey).toString("base64"),
  };
  const submit = async () => (await call("mail/drafts/" + draft.id, input)).status;
  assert.equal(await submit(), 403);
  run("trust", device);
  assert.deepEqual((await Promise.all([submit(), submit()])).sort(), [200, 403]);
  assert.equal(await submit(), 403);
  assert.equal(deliveries.length, 1);
  const message = await simpleParser(deliveries[0]);
  assert.equal(message.from.value[0].address, "a@example.org");
  assert.equal(message.to.value[0].address, "alex@example.org");
  assert.equal(message.subject, "Re: Test");
  assert.equal(message.inReplyTo, "<original@example.org>");
  assert.equal(message.references, "<original@example.org>");
  assert.equal(message.text.trim(), body);
  assert.equal((await snapshot()).length, 1);
  assert.equal((await call("mailboxes/" + rows[1].account, null, "DELETE")).status, 200);
  assert.equal((await snapshot()).length, 0);
}

// Use LOGIOS_MAIL_UI=<screenshot folder> with the Rust fixture to exercise the full settings flow.
async function inboxSetup(base, run, host, call) {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({channel:"chrome"});
  try {
    const page = await browser.newPage({viewport:{width:1100,height:800}});
    page.setDefaultTimeout(7500);
    const mail=page.locator("#setting-mail");
    const button=name=>mail.getByRole("button",{name,exact:true});
    const field=name=>mail.getByLabel(name,{exact:true});
    const provider=mail.getByRole("combobox",{name:"Mail provider"});
    const submit=()=>button("Test and save").click();
    const settings=async()=>{
      await page.goto(new URL("/",base)+"#ticket="+run("ticket")+"&setup");
      await mail.locator(":scope > button").click();
    };
    const shot=async label=>{
      await mail.evaluate(el=>el.scrollIntoView({block:"center"}));
      await page.mouse.move(1,1);
      await page.waitForTimeout(300);
      await page.screenshot({path:process.env.LOGIOS_MAIL_UI+"/"+label+".png"});
    };
    await settings();
    await provider.selectOption("imap.gmail.com");
    await field("Username").fill("demo@example.org");
    await shot("gmail");
    await field("App password").fill(randomUUID());
    await provider.selectOption("imap.mail.me.com");
    assert.equal(await field("App password").inputValue(),"");
    assert.equal(await mail.getByRole("checkbox").count(),0);
    await provider.selectOption("imap.fastmail.com");
    await mail.getByRole("checkbox").check();
    await mail.getByText(/smtp.fastmail.com/).waitFor();
    await provider.selectOption("");
    await field("IMAP host").fill(host);
    await field("Username").fill("a@example.org");
    await field("Mailbox label").fill("Work");
    await mail.getByRole("checkbox").check();
    await field("SMTP host").fill(host);
    await field("App password").fill(randomUUID());
    await submit();
    await mail.getByRole("alert").filter({hasText:"IMAP"}).waitFor();
    await submit();
    await button("Add another inbox").click();
    await button("Use the same server · "+host).click();
    assert.equal(await field("App password").inputValue(),"");
    assert.equal(await field("Mailbox label").inputValue(),"");
    assert.equal(await field("Username").inputValue(),"");
    assert.equal(await mail.getByRole("checkbox").isChecked(),false);
    await field("Username").fill("a@example.org");
    assert(await button("Test and save").isDisabled());
    await field("Username").fill("b@example.org");
    await field("Mailbox label").fill("Personal");
    await shot("second-inbox");
    await field("App password").fill(randomUUID());
    await submit();
    await button("Edit b@example.org").waitFor();
    await page.goto(new URL("/",base)+"#services");
    await page.reload();
    await mail.locator(":scope > button").click();
    await button("Edit a@example.org").waitFor();
    await button("Edit b@example.org").waitFor();
    await shot("inboxes");
    await button("Edit a@example.org").click();
    assert.equal(await field("App password").inputValue(),"");
    await field("Mailbox label").fill("Primary");
    await field("App password").fill(randomUUID());
    await submit();
    await mail.getByText("Primary",{exact:true}).waitFor();
    await mail.getByText(/SMTP configured/).waitFor();
    page.once("dialog", dialog=>dialog.accept());
    await button("Disconnect b@example.org").click();
    await button("Edit b@example.org").waitFor({state:"detached"});
    const services=(await (await call("services")).json()).services;
    const boxes=services.find(s=>s.id==="mail").mailboxes;
    assert.deepEqual(boxes.map(b=>[b.user,b.label,b.sending]),[["a@example.org","Primary",true]]);
    assert(!JSON.stringify(boxes).match(/password|secret/i));
  } finally {await browser.close()}
}
