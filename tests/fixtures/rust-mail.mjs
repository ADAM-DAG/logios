import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureBoard } from "./rust-board.mjs";
import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { execFileSync } from "node:child_process";
import { randomUUID, generateKeyPairSync, createHash, sign, X509Certificate } from "node:crypto";
import { simpleParser } from "mailparser";
import assert from "node:assert/strict";

export async function nativeMail(t, { dir, cert, ports, commands, deliveries, recipients, advance }) {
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
  const fixture = process.env.LOGIOS_MAIL_DESK ? await mailGateway() : null;
  if(fixture) env.LOGIOS_TEST_FIXTURES=String(fixture.gateway.address().port);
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
  const stored = JSON.parse(readFileSync(join(dir,"settings.json")));
  assert(stored.accounts.every(a=>a.mailPasswordV1 && a.smtp.mailPasswordV1 && !a.secret && !a.smtp.password));
  if (process.env.LOGIOS_MAIL_DESK) {
    await mailDesk(base,run,call,commands,deliveries,fixture,advance,recipients);
    return;
  }
  const duplicate = { host, user: "a@example.org", secret: randomUUID() };
  assert.equal((await call("services/mail", { ...duplicate, createOnly: true }, "PUT")).status, 409);
  assert.equal((await call("services/mail", { ...duplicate, updateId: "stale" }, "PUT")).status, 409);
  const snapshot = async () => (await (await call("snapshot")).json()).mails;
  const [rows, parallel] = await Promise.all([snapshot(), snapshot()]);
  assert.deepEqual(parallel, rows);
  const phone = await (await call("snapshot?view=phone")).json();
  assert.equal(phone.mails.length, 2);
  assert(phone.mails.every(row => !("body" in row) && !("html" in row)));
  assert(!("overview" in phone));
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
  const replyPath = "mail/" + rows[0].id + "/draft";
  const { draft } = await (await call(replyPath, { body: "First draft" })).json();
  assert.equal((await call(replyPath + "?view=phone", { body: "Stale edit" })).status, 409);
  const existing = await (await call("drafts/" + draft.id + "?view=phone")).json();
  assert.equal(existing.draft.base, draft.base);
  assert.equal(existing.draft.text, "First draft");
  const compact = await (await call("snapshot?view=phone")).text();
  const desktop = await (await call("snapshot")).text();
  assert(Buffer.byteLength(compact) < Buffer.byteLength(desktop));
  t.diagnostic("Two-inbox snapshot bytes, desktop " + Buffer.byteLength(desktop) +
    ", phone " + Buffer.byteLength(compact));
  if (process.env.LOGIOS_IOS_CONTRACTS) {
    execFileSync(process.env.LOGIOS_IOS_CONTRACTS, ["--mail-snapshot"], { input: compact });
    t.diagnostic("Swift decoded the Rust mail snapshot");
  }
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
    await provider.selectOption("imap.hostinger.com");
    await field("Mailbox password").fill(randomUUID());
    await mail.getByRole("checkbox").check();
    await mail.getByText(/smtp.hostinger.com/).waitFor();
    await provider.selectOption("imap.gmail.com");
    await button("Use an app password instead").click();
    assert.equal(await field("App password").inputValue(),"");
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
    await button("Add multiple inboxes").click();
    const users=Array.from({length:15},(_,i)=>"desk"+(i+1)+"@example.org");
    await field("Mailbox addresses").fill(JSON.stringify({inboxes:[...users,"DESK1@example.org","a@example.org"]}));
    await mail.getByText(/15 new · 1 already connected/).waitFor();
    await shot("batch");
    await field("Provider").selectOption("other");
    await field("Shared IMAP host").fill(host);
    await mail.getByRole("checkbox").check();
    await field("Shared SMTP host").fill(host);
    await button("Review inboxes").click();
    for(const user of users.slice(0,-1)) await field("Password for "+user).fill(randomUUID());
    await button("Test and connect").click();
    await mail.getByText("14 of 15 connected").waitFor();
    await button("Retry remaining").waitFor();
    await field("Password for "+users.at(-1)).fill(randomUUID());
    await button("Retry remaining").click();
    await mail.getByText("15 of 15 connected").waitFor();
    await button("Done").click();
    await button("Edit "+users.at(-1)).waitFor();
    const saved=(await (await call("services")).json()).services.find(s=>s.id==="mail").mailboxes;
    assert.equal(saved.length,16);
    assert(saved.every(b=>b.sending && b.host===host));
  } finally {await browser.close()}
}

async function mailDesk(base,run,call,commands,deliveries,fixture,advance,recipients){
  const {chromium}=await import("playwright-core");
  const {calls,mode,gateway}=fixture;
  const browser=await chromium.launch({channel:"chrome"});
  try{
    assert.equal((await call("services/hermes",{url:"http://127.0.0.1:"+gateway.address().port,secret:"fixture-secret"},"PUT")).status,200);
    assert.equal((await call("models",{mail:"hermes",chat:"off",vision:"off"},"PUT")).status,200);
    const {publicKey,privateKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
    const macMailKey=publicKey.export({type:"spki",format:"der"}).toString("base64");
    assert.equal((await call("login",{macMailKey,key:run("key")})).status,401);
    const page=await browser.newPage({viewport:{width:1100,height:760},userAgent:"LogiosServer/1"});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(5500);
    const ticket=run("ticket");
    assert.ok((await page.request.post(base+"login",{data:{ticket,macMailKey}})).ok());
    assert.equal((await call("login",{ticket,macMailKey})).status,401);
    const workspace=async()=>await (await page.request.get(base+"mail/workspace")).json();
    const before=await workspace();
    assert.equal(before.mac,true);
    assert.equal(before.boxes.length,2);
    const box=before.boxes[0];
    const act=(action)=>call("mail/assistant",{action,account:box.id,route:"hermes"});
    assert.equal((await act("send")).ok,false);
    assert.equal((await act("run")).status,403);
    assert.equal(calls.length,0);
    const access=async(key,mode)=>{
      const {revision}=await (await call("chat/access")).json();
      assert.equal((await call("chat/access",{key,mode,revision},"PUT")).status,200);
    };
    for (const key of ["read","draft","sort",...before.boxes.map(b=>"account-"+b.id)]) {
      await access(key,"allow");
    }
    assert.equal((await act("run")).status,422);
    assert.equal((await workspace()).drafts.length,0);
    mode.reject=false;
    assert.equal((await call("models",{mail:"off",chat:"hermes",vision:"off"},"PUT")).status,200);
    await call("ready",{});
    await page.goto(new URL("/",base).href);
    const click=name=>page.getByRole("button",{name,exact:true}).first().click();
    const shot=async label=>{
      await page.waitForTimeout(360);
      await page.screenshot({path:process.env.LOGIOS_MAIL_DESK+"/"+label+".png"});
    };
    await page.locator("[data-splash]").waitFor({state:"detached"});
    await page.locator("header nav").getByText(/^Mail/).first().click();
    await page.locator("article strong").getByText("inbox").waitFor();
    assert.equal(await page.locator("article img, article script").count(),0);
    await click("Load full message and attachments");
    const received=page.getByRole("link",{name:/numbers.bin/});
    const href=await received.getAttribute("href");
    const incoming=await page.request.get(new URL(href,base).href);
    assert.deepEqual(await incoming.body(),Buffer.from([0,1,2,3,255]));
    assert.equal((await page.request.get(new URL(href.replace("validity=13","validity=14"),base).href)).ok(),false);
    await click("Reply all");
    assert.equal(await page.getByLabel("Cc",{exact:true}).inputValue(),"colleague@example.org, team@example.org");
    await page.getByRole("dialog").getByRole("button",{name:"Close",exact:true}).click();
    await shot("inbox");
    const rows = page.locator("button[data-message]");
    assert.equal(await rows.count(), 2);
    // File mail across accounts in one request, then undo against the real store.
    const writes = [];
    page.on("request", r => {
      if (r.url() === base + "mail/status") writes.push(r.postDataJSON());
    });
    await click("Select");
    await rows.first().click();
    await rows.last().click();
    await click("Mark done");
    await page.getByText("2 messages marked done", {exact:true}).waitFor();
    assert.equal(await rows.count(), 0);
    assert.equal(writes.length, 1);
    assert.deepEqual(new Set(writes[0].ids), new Set(before.rows.map(r => r.id)));
    assert((await workspace()).rows.every(r => r.state === "done"));
    await page.getByRole("button", {name:/^Undo/}).last().click();
    await rows.first().waitFor();
    assert.equal(await rows.count(), 2);
    assert.equal(writes.length, 2);
    assert((await workspace()).rows.every(r => r.state === "open"));
    const priorityTab = name => page.getByRole("tab", {name: new RegExp("^" + name)});
    assert.equal(await priorityTab("Needs you").getAttribute("aria-selected"), "true");
    await priorityTab("FYI").click();
    assert.equal(await rows.count(), 0);
    await priorityTab("Needs you").click();
    // Keep the first account unlabelled for the opt-in automation test below.
    const mailbox = page.getByLabel("Mailbox", {exact:true});
    await mailbox.selectOption(before.boxes[1].id);
    await click("Move to FYI");
    await rows.first().waitFor({state:"detached"});
    await priorityTab("FYI").click();
    assert.equal(await rows.count(), 1);
    await click("Needs you");
    await rows.first().waitFor({state:"detached"});
    await priorityTab("Needs you").click();
    await mailbox.selectOption("");
    await click("Create group");
    const editor = page.getByRole("dialog");
    await editor.getByLabel("Group name").fill("Studio");
    await editor.getByRole("checkbox").first().check();
    await shot("create-group");
    await click("Save group");
    await editor.waitFor({state:"detached"});
    assert.equal(await rows.count(), 1);
    assert.deepEqual((await workspace()).groups[0].accounts, [box.id]);
    await shot("groups");
    await mailbox.selectOption(before.boxes[1].id);
    assert.equal(await rows.count(), 1);
    await click("Studio");
    const search = page.getByLabel("Search mail", {exact:true});
    await search.fill("Alex");
    const request = page.waitForRequest(r => r.url().endsWith("/mail/search"));
    await search.press("Enter");
    const scoped = await request;
    assert.deepEqual(scoped.postDataJSON().cursors, {[box.id]:null});
    assert((await scoped.response()).ok());
    await click("All inboxes");
    await click("Manage groups");
    await editor.getByRole("button", {name:/Studio/}).click();
    await editor.getByLabel("Group name").fill("Work");
    await editor.getByRole("checkbox").last().check();
    await click("Save group");
    await editor.waitFor({state:"detached"});
    assert.equal((await workspace()).groups[0].accounts.length, 2);
    await page.setViewportSize({width:320,height:740});
    await shot("groups-phone");
    assert(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
    await page.setViewportSize({width:1100,height:760});
    await click("Manage groups");
    await editor.getByRole("button", {name:/Work/}).click();
    page.once("dialog", dialog=>dialog.accept());
    await click("Remove group");
    await editor.waitFor({state:"detached"});
    assert.deepEqual((await workspace()).groups, []);
    assert.equal(await rows.count(), 2);
    await rows.first().focus();
    await page.keyboard.press("ArrowDown");
    assert.equal(await rows.last().getAttribute("aria-pressed"), "true");
    await page.keyboard.press("ArrowUp");
    assert.equal(await rows.first().getAttribute("aria-pressed"), "true");
    await page.keyboard.press("Meta+f");
    assert(await page.getByLabel("Search mail", {exact:true}).evaluate(el => el === document.activeElement));
    const priority = page.getByLabel("Priority", {exact:true});
    await priority.selectOption("files");
    assert.equal(await rows.count(), before.rows.filter(m => m.files?.length).length);
    await priority.selectOption("draft");
    assert.equal(await rows.count(), 0);
    await priority.selectOption("unread");
    assert.equal(await rows.count(), before.rows.filter(m => m.unread).length);
    await priority.selectOption("All");
    await page.getByLabel("Search mail", {exact:true}).fill("b@example.org");
    assert.equal(await rows.count(), 1);
    await page.getByLabel("Search mail", {exact:true}).fill("");
    if (process.env.LOGIOS_ASK_MAIL) {
      await click("Ask Hermes");
      const chat=page.locator("[data-chat-panel]");
      const ask=async text=>{
        await chat.locator("[data-composer]").fill(text);
        await chat.locator("[data-composer]").press("Enter");
      };
      await shot("start");
      await click("Chat access");
      const pane=page.getByRole("dialog");
      await pane.getByLabel("Save reply drafts").waitFor();
      await shot("permissions");
      await page.setViewportSize({width:320,height:740});
      await shot("permissions-phone");
      assert(await pane.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await pane.getByRole("button",{name:"Close",exact:true}).click();
      await page.setViewportSize({width:1100,height:760});
      await chat.locator('[data-starter="Check inboxes"]').click();
      await page.getByText("Allow and ask again").waitFor();
      assert.equal(calls.length,1);
      page.once("dialog", dialog=>dialog.accept());
      await click("Allow and ask again");
      await chat.getByText(/Two messages from Alex/).waitFor();
      await chat.getByText(/2 of 2 inboxes checked/).first().waitFor();
      const prompt=calls.at(-1).messages[0].content;
      assert.match(prompt,/a@example.org/);
      assert.match(prompt,/b@example.org/);
      assert.doesNotMatch(prompt,/fixture-secret|mailPasswordV1|127\.0\.0\.1/);
      await shot("chat");
      await chat.getByRole("button", {name:"Mark this page done"}).click();
      await chat.getByText("Marked 2 messages as done in Logios.").waitFor();
      await rows.first().waitFor({state:"detached"});
      assert((await workspace()).rows.every(m => m.state === "done"));
      await chat.getByRole("button", {name:"Undo",exact:true}).click();
      await chat.getByText("Reopened 2 messages in Logios.").waitFor();
      await rows.nth(1).waitFor();
      assert((await workspace()).rows.every(m => m.state === "open"));
      await ask("Find email from Alex");
      await chat.getByText(/Two messages from Alex/).nth(1).waitFor();
      assert(commands.includes("SEARCH"));
      await ask("Draft a reply to the first one");
      await chat.getByText(/Review draft/).waitFor();
      assert.equal((await workspace()).drafts.length,1);
      assert.equal((await workspace()).drafts[0].to,"alex@example.org");
      assert(calls.every(c=>c.tool_choice==="none"));
      await shot("reply");
      await page.setViewportSize({width:390,height:810});
      await shot("reply-phone");
      await chat.getByText(/Review draft/).click();
      await page.getByRole("dialog").getByText("Draft prepared for review.").waitFor();
      await page.getByRole("dialog").getByRole("button",{name:"Close",exact:true}).click();
      const question=async(text,model)=>await (await call("chat",{id:randomUUID(),text,model})).text();
      assert.match(await question("Send my latest email"),/Only you/);
      assert.match(await question("Delete my emails"),/Only you/);
      assert.match(await question("Check my inbox","other"),/default chat model/);
      mode.reject=true;
      assert.match(await question("Draft replies to my emails"),/Nothing was saved/);
      assert.equal((await workspace()).drafts.length,1);
      assert.equal(deliveries.length,0);
      assert(!commands.includes("MOVE") && !commands.includes("STORE"));
      await question("How do email headers work?");
      assert.equal(calls.at(-1).messages[0].content,"How do email headers work?");
      await question("Which planet is largest?");
      assert.equal(calls.at(-1).messages[0].content,"Which planet is largest?");
      mode.reject=false;
      const askApi=async (text,previous,confirm=false) => {
        const id=randomUUID();
        const response=await call("chat",{id,text,previous,confirm});
        assert(response.ok);
        const frames=(await response.text()).split("\n").filter(l=>l.startsWith("data: ")).map(l=>JSON.parse(l.slice(6)));
        assert(frames.every(frame=>frame.type!=="done" || frame.done));
        return {...frames.at(-1),id};
      };
      const selected = await askApi("What needs me in my inboxes?");
      const priorCalls = calls.length;
      const one = await askApi("Mark message #1 done", selected.id);
      assert.equal(one.mail.statusChange.ids.length, 1);
      assert.equal((await workspace()).rows.filter(m => m.state === "done").length, 1);
      await askApi("Undo", one.id);
      assert.equal(calls.length, priorCalls);
      assert((await workspace()).rows.every(m => m.state === "open"));
      await access("sort", "ask");
      const fresh = await askApi("What needs me in my inboxes?");
      const pending = await askApi("Mark those as done", fresh.id);
      assert(pending.mail.confirm && pending.mail.statusAction === "Mark done");
      assert((await workspace()).rows.every(m => m.state === "open"));
      await access("sort", "block");
      assert.equal((await call("chat",{id:randomUUID(),text:"Mark done",previous:pending.id,confirm:true})).status,409);
      assert.match((await askApi("Mark all my emails as done")).text,/blocked/);
      assert((await workspace()).rows.every(m => m.state === "open"));
      await access("sort", "allow");
      const review = await askApi("Mark all archive emails done");
      assert.equal(review.mail.results.length,138);
      const changed = await askApi("Mark done",review.id,true);
      assert.equal(changed.mail.statusChange.ids.length,138);
      assert.equal((await call("chat",{id:randomUUID(),text:"Mark done",previous:review.id,confirm:true})).status,409);
      const reversed = await askApi("Undo marking done", changed.id);
      assert.equal(reversed.mail.statusChange.ids.length,138);
      assert.equal((await workspace()).drafts.length,1);
      assert((await workspace()).rows.every(m => m.state === "open"));
      const first=await askApi("Check archive emails");
      assert.equal(first.mail.results.length,48);
      assert(first.mail.more);
      const second=await askApi("Continue search for older results",first.id);
      const third=await askApi("Continue search for older results",second.id);
      assert.equal(third.mail.more,false);
      assert.match(third.mail.coverage,/138 matches/);
      assert(third.mail.results.some(m=>m.subject==="Ancient invoice"));
      const summary=await askApi("Review all matches in archive emails");
      assert.equal(summary.mail.results.length,138);
      assert.equal(summary.mail.more,false);
      const old=await askApi("Find Ancient email");
      assert.equal(old.mail.results.length,2);
      assert.match(calls.at(-1).messages[0].content,/Reference 2/);
      const full=await askApi("Read message #1",old.id);
      assert.equal(full.mail.results.length,1);
      const thread=await askApi("Show thread #1",old.id);
      assert(thread.mail.results.length>0);
      commands.push("simulateOffline");
      const partial=await askApi("Check archive emails");
      assert(partial.mail.gaps.some(g=>g.includes("b@example.org")));
      await access("account-"+box.id,"block");
      await askApi("What needs me in my inboxes?");
      assert.doesNotMatch(calls.at(-1).messages[0].content,/a@example.org/);
      assert.equal((await act("enable")).status,403);
      const running=randomUUID();
      mode.delay=true;
      const start=calls.length;
      const stream=await call("chat",{id:running,text:"What needs me in my inboxes?"});
      for(let n=0;n<100 && calls.length===start;n++)await delay(20);
      assert(calls.length>start);
      assert((await call("chat/runs/"+running+"/stop",{})).ok);
      assert.match(await stream.text(),/"stopped":true/);
      const beforeDrafts=(await workspace()).drafts.length;
      const waiting=calls.length;
      const inflight=askApi("Draft replies for the mail that needs me.");
      for(let n=0;n<100 && calls.length===waiting;n++)await delay(20);
      assert(calls.length>waiting);
      await access("draft","block");
      assert((await inflight).failed);
      mode.delay=false;
      assert.equal((await workspace()).drafts.length,beforeDrafts);
      assert.match((await askApi("Draft replies to my emails")).text,/blocked/);
      await access("read","ask");
      const permission=await askApi("What needs me in my inboxes?");
      assert(permission.mail.confirm);
      await access("read","block");
      assert.equal((await call("chat",{id:randomUUID(),text:"Allow once",previous:permission.id,confirm:true})).status,409);
      const request=await askApi("Turn on service alerts");
      assert(request.mail.confirm);
      assert(!(await (await call("services")).json()).preferences.serviceAlerts);
      const action=await askApi("Allow once",request.id,true);
      assert.match(action.text,/Saved/);
      const resume=await call("chat",{id:action.id,text:"Allow once",previous:request.id,confirm:true});
      assert.match(await resume.text(),/Saved/);
      const note=await askApi("Pin a note");
      assert(note.mail.confirm);
      assert.match((await askApi("Allow once",note.id,true)).text,/Note pinned/);
      assert.match((await askApi("Change briefing time")).text,/couldn’t verify/);
      assert((await (await call("services")).json()).preferences.serviceAlerts);
      assert.equal((await call("chat",{id:randomUUID(),text:"Allow once",previous:request.id,confirm:true})).status,409);
      await access("alerts","block");
      assert.match((await askApi("Turn on service alerts")).text,/blocked/);
      await access("tasks","allow");
      assert.match((await askApi("Show tasks")).text,/Enkrio/);
      assert.match((await askApi("Launch command")).text,/couldn’t verify/);
      const vitals={cores:12,cpuFraction:.31,load:[1.2,1.3,1.4],memUsed:9e9,memTotal:24e9,diskUsed:410e9,diskTotal:500e9,uptimeSec:77581};
      assert(!(await call("mac-stats",vitals)).ok);
      assert((await page.request.post(base+"mac-stats",{data:vitals})).ok());
      assert.equal((await (await call("snapshot")).json()).machines.length,1);
      assert.equal((await (await page.request.get(base+"snapshot")).json()).machines.length,2);
      await page.setViewportSize({width:1280,height:820});
      await click("Ask Hermes");
      await ask("Check live stats for my Mac and Linux server.");
      await chat.getByRole("button",{name:"Allow once",exact:true}).click();
      await chat.getByText(/Connected Mac · CPU 31%/).waitFor();
      await access("mac","block");
      await ask("Check live stats for my Mac and Linux server.");
      await chat.getByRole("button",{name:"Allow once",exact:true}).last().click();
      await chat.getByText(/mac · access blocked/).waitFor();
      // Run the desktop Mac browser against a Linux-shaped host fixture.
      await page.route("**/api/snapshot*",async route=>{
        const response=await route.fetch();
        const json=await response.json();
        Object.assign(json.machines[0],{name:"Linux server",os:"Linux",kind:"server",
          stats:{...vitals,memUsed:14e9,memTotal:32e9,cpuFraction:.18,cores:16,diskUsed:110e9,diskTotal:256e9,reportedAt:Date.now()}});
        await route.fulfill({response,json});
      });
      await page.reload();
      await page.locator("[data-splash]").waitFor({state:"detached"});
      await page.locator("header nav").getByText("Machines").click();
      await page.locator('[data-machine-id="connected-mac"]').waitFor();
      await page.waitForTimeout(500);
      await shot("machines");
      await page.setViewportSize({width:390,height:810});
      await shot("machines-phone");
      assert((await page.request.delete(base+"mac-stats")).ok());
      assert.equal((await (await page.request.get(base+"snapshot")).json()).machines.length,1);
      await page.setViewportSize({width:1220,height:820});
      await page.locator("header nav").getByText(/^Mail/).first().click();
      await click("Archive");
      await page.getByText("Archive item 69").first().waitFor();
      await shot("archive");
      await page.setViewportSize({width:320,height:740});
      await shot("archive-phone");
      assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      await page.setViewportSize({width:1220,height:820});
      await page.getByLabel("Search mail",{exact:true}).fill("Ancient");
      await page.getByLabel("Search mail",{exact:true}).press("Enter");
      await page.getByText("Ancient invoice").first().waitFor();
      await shot("history-search");

      await access("account-"+box.id,"allow");
      await access("read","allow");
      for (let n=3; n<=9; n++) {
        assert((await call("services/mail", {
          host:"127.0.0.1", user:"test"+n+"@example.org", secret:randomUUID(),
        },"PUT")).ok);
      }
      for (const extra of (await workspace()).boxes.slice(2)) await access("account-"+extra.id,"allow");
      const batch = await askApi("Mark all archive emails done");
      assert(batch.mail.more && batch.mail.gaps.some(g=>g.includes("b@example.org")));
      const appliedBatch = await askApi("Mark done",batch.id,true);
      assert(appliedBatch.mail.more);
      const nextBatch = await askApi("Continue search for older results",appliedBatch.id);
      assert.equal(nextBatch.mail.statusAction,"Mark done");
      assert(nextBatch.mail.results.length > 0);
      assert((await call("chat/runs/"+nextBatch.id+"/stop",{})).ok);
      assert.equal((await call("chat",{id:randomUUID(),text:"Mark done",previous:nextBatch.id,confirm:true})).status,409);
      await askApi("Undo marking done",appliedBatch.id);
      commands.push("simulateGitHub");
      await call("mail/workspace?fresh=1");
      await click("Inbox");
      await click("Ask Hermes");
      await chat.locator("[data-new-conversation]").click();
      const example = "can you mark all the chat gpt github emails as done";
      await ask(example);
      const preview = chat.getByRole("button", {name:"Mark done",exact:true});
      await preview.waitFor();
      await chat.getByText(/9 of 9 inboxes checked.*11 searched.*complete/).waitFor();
      assert.equal(await chat.locator("details[open] li").count(),8);
      assert.equal(await chat.locator("details[open]").getByText(/other.project/).count(),0);
      assert((await workspace()).rows.every(m=>m.state==="open"));
      await shot("done-preview");
      await page.setViewportSize({width:390,height:810});
      const visibleAction = async button => {
        await page.waitForTimeout(600);
        assert(await button.evaluate(el => {
          const rect = el.getBoundingClientRect();
          return [rect.top + 6, rect.bottom - 6].every(y =>
            el.contains(document.elementFromPoint(rect.x + rect.width / 2, y)));
        }), "Mail action must be fully visible without scrolling");
      };
      await visibleAction(preview);
      await shot("done-compact");
      assert(await chat.evaluate(el=>el.scrollWidth<=el.clientWidth));
      const callsBefore = calls.length;
      await preview.click();
      await chat.getByText("Marked 8 messages as done in Logios.").waitFor();
      assert.equal(calls.length, callsBefore);
      const after = await (await call("mail/workspace?fresh=1")).json();
      assert.equal(after.rows.filter(m=>m.state==="done").length,8);
      assert(after.rows.filter(m=>m.state==="done").every(m=>m.subject.includes("codex")));
      await visibleAction(chat.getByRole("button",{name:"Undo",exact:true}));
      await shot("done-result");
      await chat.getByRole("button",{name:"Undo",exact:true}).click();
      await chat.getByText("Reopened 8 messages in Logios.").waitFor();
      assert((await workspace()).rows.every(m=>m.state==="open"));
      await ask(example);
      await chat.getByRole("button",{name:"Cancel",exact:true}).click();
      await chat.getByText("Review cancelled.").waitFor();
      assert.equal(await preview.count(),0);
      assert((await workspace()).rows.every(m=>m.state==="open"));
      // A stale selection must never override a later manual change.
      const stale = await askApi(example);
      const id = after.rows.find(m=>m.state==="done").id;
      await call("mail/status",{ids:[id],status:"waiting"});
      assert.match((await askApi("Mark done", stale.id, true)).text,/selection changed/);
      assert((await workspace()).rows.every(m=>m.state===(m.id===id?"waiting":"open")));
      await call("mail/status",{ids:[id],status:"open"});
      assert(!commands.includes("MOVE") && !commands.includes("STORE"));
      assert.equal(deliveries.length,0);
      assert.deepEqual(errors,[]);
      return;
    }
    await click("Inbox automation");
    page.once("dialog", dialog=>dialog.accept());
    await click("Use Hermes · default for mail");
    await page.getByText("Hermes · default",{exact:true}).first().waitFor();
    assert.equal((await workspace()).boxes[0].auto,false);
    assert.equal(calls.length,1);
    await shot("actions");
    await click("Sort and draft up to 8 recent messages");
    await page.getByText(/1 sorted/).waitFor();
    assert.equal(calls.length,2);
    assert.equal(calls[0].tool_choice,"none");
    assert.doesNotMatch(JSON.stringify(calls),/fixture-secret|example\.org|Tea & coffee|127\.0\.0\.1/);
    const after=await workspace();
    assert.equal(after.drafts.length,1);
    const draft=after.drafts[0];
    assert.equal(draft.to,"alex@example.org");
    assert.equal(draft.mailbox,box.user);
    assert.equal(draft.by,"ai");
    await act("run");
    assert.equal(calls.length,2);
    assert.equal((await act("enable")).status,200);
    assert.equal((await workspace()).boxes[0].auto,true);
    assert.equal((await act("stop")).status,200);
    assert.equal((await workspace()).boxes[0].auto,false);
    assert.equal(deliveries.length,0);
    assert(!commands.includes("MOVE"));
    await click("View drafts");
    await click("Open draft");
    await shot("draft");
    const approval=(v)=>{
      const payload=JSON.stringify({...v,at:Date.now()});
      return {payload,signature:sign("sha256",Buffer.from(payload),privateKey).toString("base64")};
    };
    const submit=async input=>(await page.request.post(base+"mail/approve",{data:input})).status();
    assert.equal(await submit({action:"send",id:draft.id}),403);
    const proof=approval({...draft,action:"discard"});
    assert.equal(await submit({...proof,payload:proof.payload.replace("discard","send")}),403);
    assert.equal((await call("mail/approve",proof)).status,403);
    assert.equal(await submit(approval({...draft,to:"other@example.org",action:"send"})),409);
    page.once("dialog",dialog=>dialog.dismiss());
    await click("Review & send");
    await page.waitForTimeout(300);
    assert.equal(deliveries.length,0);
    assert.equal(await submit(proof),409);
    await page.getByLabel("Subject",{exact:true}).fill("New reply title");
    await page.getByLabel("To",{exact:true}).fill("alex@example.org, pat@example.org");
    await click("Cc");
    await page.getByLabel("Cc",{exact:true}).fill("copy@example.org");
    await click("Bcc");
    await page.getByLabel("Bcc",{exact:true}).fill("private@example.org");
    const body=page.getByLabel("Message",{exact:true});
    await body.click();
    await body.press("Meta+a");
    await page.keyboard.insertText("Agenda for Friday");
    await body.selectText();
    await click("Bold");
    await body.locator("strong").waitFor();
    await body.press("End");
    await body.press("Enter");
    await body.press("Meta+b");
    await body.pressSequentially("Please review the attached notes.");
    await body.press("Enter");
    await click("Insert link");
    await page.getByLabel("Link address").fill("https://example.org/agenda");
    await click("Apply");
    await body.locator("a").waitFor();
    await page.locator('input[type=file][multiple]').last().setInputFiles([
      {name:"Notes.txt",mimeType:"text/plain",buffer:Buffer.from("Confidential notes")},
      {name:"data.bin",mimeType:"application/octet-stream",buffer:Buffer.from([0,255,1,2])},
      {name:"extra.txt",mimeType:"text/plain",buffer:Buffer.from("Extra")}
    ]);
    await click("Remove extra.txt");
    await shot("compose");
    await page.setViewportSize({width:390,height:844});
    await shot("compose-phone");
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.setViewportSize({width:1100,height:760});
    await click("Save draft");
    await page.getByRole("dialog").waitFor({state:"hidden"});
    const edited=(await workspace()).drafts[0];
    assert.equal(edited.files.length,2);
    assert.equal(edited.files[0].data,undefined);
    assert.equal((await page.request.get(base+"mail/files/"+edited.id+"/0")).status(),200);
    assert.match(edited.html,/<strong>Agenda for Friday<\/strong>/);
    assert(edited.html.includes('href="https://example.org/agenda"'));
    for(const change of [{cc:""},{bcc:""},{files:[]},{formatting:"other"}]){
      assert.equal(await submit(approval({...edited,...change,action:"send"})),409);
    }
    assert.equal(deliveries.length,0);
    await click("Open draft");
    await page.getByText("Notes.txt",{exact:true}).last().waitFor();
    await body.locator("strong").waitFor();
    let approved;
    page.once("dialog",async dialog=>{
      approved=approval(JSON.parse(dialog.defaultValue()));
      await dialog.accept(JSON.stringify(approved));
    });
    await click("Review & send");
    await page.getByRole("dialog").waitFor({state:"hidden"});
    assert.equal(deliveries.length,1);
    const sent=await simpleParser(deliveries[0]);
    assert.equal(sent.subject,"New reply title");
    assert.deepEqual(sent.to.value.map(m=>m.address),["alex@example.org","pat@example.org"]);
    assert.equal(sent.cc.value[0].address,"copy@example.org");
    assert.equal(sent.bcc,undefined);
    assert.equal(recipients.length,4);
    assert(recipients.some(r=>r.includes("private@example.org")));
    assert(!deliveries[0].includes("private@example.org"));
    assert.match(sent.html,/<strong>Agenda for Friday/);
    assert.match(sent.text,/Please review/);
    assert.equal(sent.attachments.length,2);
    assert.equal(sent.attachments[0].filename,"Notes.txt");
    assert.equal(sent.attachments[0].content.toString(),"Confidential notes");
    assert.deepEqual(sent.attachments[1].content,Buffer.from([0,255,1,2]));
    assert.equal(await submit(approved),409);
    assert.equal((await workspace()).sent.length,1);
    await click("Compose");
    await page.getByLabel("To",{exact:true}).fill("new@example.org");
    await page.getByLabel("Subject",{exact:true}).fill("Project update");
    await page.getByLabel("Message",{exact:true}).fill("Progress report.");
    await click("Save draft");
    await page.getByRole("dialog").waitFor({state:"hidden"});
    const fresh=(await workspace()).drafts[0];
    assert.equal(fresh.kind,"new");
    assert.equal(await submit(approval({...fresh,action:"discard"})),200);
    assert.equal((await workspace()).drafts.length,0);
    await click("Inbox");
    await page.setViewportSize({width:390,height:844});
    await shot("phone");
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const row=(await workspace()).rows[1];
    const trash={...row,to:row.address,action:"trash"};
    assert.equal(await submit(approval({...trash,validity:14})),400);
    assert.equal(await submit(approval({...trash,subject:"Wrong"})),409);
    assert(!commands.includes("MOVE"));
    assert.equal(await submit(approval(trash)),200);
    assert.equal(commands.filter(x=>x==="MOVE").length,1);
    assert(!commands.includes("EXPUNGE"));
    assert.equal((await act("enable")).status,200);
    advance();
    for(let i=0;i<50 && !(await workspace()).drafts.length;i++)await delay(100);
    const automatic=await workspace();
    assert.equal(automatic.drafts.length,1);
    assert.equal(automatic.drafts[0].account,box.id);
    assert.equal(calls.length,3);
    assert.equal(deliveries.length,1);
    assert.equal(commands.filter(x=>x==="MOVE").length,1);
    assert.equal((await act("stop")).status,200);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();gateway.close();}
}


async function mailGateway(){
  const calls=[];
  const mode={reject:true};
  const gateway=createServer(async(req,res)=>{
    res.setHeader("Content-Type","application/json");
    if(req.url.endsWith("/v1/models"))return res.end(JSON.stringify({data:[{id:"fixture"}]}));
    let b="";for await(const chunk of req)b+=chunk;calls.push(JSON.parse(b));
    const input=calls.at(-1).messages[0].content;
    const respond=content=>res.end(JSON.stringify({choices:[{message:{content}}]}));
    if(input.startsWith("Choose one Logios action")){
      if (input.endsWith("Turn on service alerts"))return respond('{"action":"alerts","enabled":true}');
      if (input.endsWith("Pin a note"))return respond('{"action":"note","title":"Test","body":"Call Alex"}');
      if (input.endsWith("Change briefing time"))return respond('{"action":"schedule","times":["27:00"],"zone":"UTC"}');
      if (input.endsWith("Show tasks"))return respond('{"action":"tasks"}');
      if (input.endsWith("Launch command"))return respond('{"action":"shell"}');
      return respond('{"action":"chat"}');
    }
    if(input.startsWith("Plan a mailbox lookup") && input.includes("chat gpt github emails"))
      return respond('{"folder":"all","term":"github","unread":true}');
    if(input.startsWith("Select mail for a Done preview")) {
      const rows = JSON.parse(input.split("\nMessages: ").at(-1));
      const matches = rows.filter(m => !m.subject.includes("other/project")).map(m => m.index);
      return respond(JSON.stringify({matches}));
    }
    if(input.startsWith("Plan a mailbox lookup") && input.includes("archive emails"))return respond('{"folder":"archive","term":""}');
    if(input.startsWith("Plan a mailbox lookup") && input.includes("Ancient email"))return respond('{"folder":"archive","term":"Ancient"}');
    if(input.startsWith("Plan a mailbox lookup") && input.includes("email headers"))return respond('{"lookup":false}');
    if(input.startsWith("Plan a mailbox lookup"))return respond(JSON.stringify({term:input.includes("from Alex")?"Alex":"",sender:true}));
    if(input.startsWith("Answer a mail question")){
      if(mode.delay)await delay(1200);
      if(!input.includes("Reply drafts allowed: true"))return respond("Two messages from Alex need attention.");
      const action={index:0,draft:"Draft prepared for review."};
      if(mode.reject)action.send=true;
      return respond(JSON.stringify({answer:"Here’s the proposed reply.",actions:[action]}));
    }
    const action={index:0,label:"needs",draft:"I’ll check the details and get back to you today."};
    if(mode.reject)action.send=true;
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify([action])}}]}));
  }).listen(0,"127.0.0.1");
  await once(gateway,"listening");
  return {calls,mode,gateway};
}
