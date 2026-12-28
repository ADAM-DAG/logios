// Run after npm run build. All requests are intercepted, including the inbox.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch(process.platform === "darwin" ? { channel: "chrome" } : {});
const page = await browser.newPage({ viewport: { width: 1200, height: 810 }, reducedMotion: "reduce" });
page.setDefaultTimeout(6000);
const errors = [];
page.on("pageerror", (e) => {
  errors.push(e.message);
  console.error(e.message);
});
const boxes = Array.from({ length: 9 }, (_, i) => ({
  id: "box" + i,
  label: "Mailbox " + i,
  user: "fixture" + i + "@example.org",
  online: true,
  cursor: "older",
}));
const id = (n) => n.toString(16).padStart(32, "0");
const now = Date.now();
const row = (i) => ({
  id: id(i),
  account: boxes[i % 9].id,
  mailbox: boxes[i % 9].user,
  receivedAt: now - 60_000 * i,
  subject: "Review " + i,
  from: "Team " + i,
  address: "example@example.org",
  body: "A status update for this project. ".repeat(120),
  bucket: "needs",
  state: "open",
  unread: i % 2 === 0,
  folder: "INBOX",
  uid: i + 1,
  validity: 2,
});
const rows = Array.from({ length: 288 }, (_, i) => row(i));
const writes = [];
let reads = 0,
  reject = false,
  hold,
  editorRequests = 0;
await page.route("**/*", async (route) => {
  const request = route.request(),
    path = new URL(request.url()).pathname;
  const send = (json) => route.fulfill({ json });
  if (path === "/") return route.fulfill({ path: "dist/index.html" });
  if (path.includes("/MailEditor-")) editorRequests++;
  if (path.startsWith("/assets/")) return route.fulfill({ path: "dist" + path });
  if (path === "/api/services") return send({ ready: true });
  if (path === "/api/snapshot")
    return send({
      overview: {
        mailDesk: true,
        services: [{ id: "mail", name: "Mail", status: "up" }],
        samples: [],
        schedule: { times: [] },
      },
      mails: [],
      handled: [],
      mailCounts: { needs: rows.filter((r) => r.state === "open").length, fyi: 0 },
      sources: {},
      threads: [],
      projects: [],
      machines: [],
      usage: [],
      subscriptions: [],
      digest: { items: [], at: now, title: "Inbox" },
    });
  if (path === "/api/mail/workspace") {
    reads++;
    const snapshot = structuredClone(rows);
    if (hold) await hold;
    return send({ boxes, rows: snapshot, drafts: [], sent: [], mac: true });
  }
  if (path === "/api/mail/search") return send({ rows: [row(287), row(288)], cursors: {}, gaps: [] });
  if (path === "/api/mail/status") {
    const body = request.postDataJSON();
    writes.push(body);
    if (reject) return route.fulfill({ status: 500, json: { error: "Test failure" } });
    for (const r of rows) if (body.ids.includes(r.id)) r.state = body.status;
    return send({ ok: true });
  }
  if (path === "/api/widgets") return send({ widgets: [], home: [] });
  return send({});
});
const messages = page.locator("button[data-message]");
const button = (name) => page.getByRole("button", { name, exact: true });
try {
  await page.goto("http://127.0.0.1/?chat=0#/mail");
  await messages.first().waitFor();
  await page.locator("[data-splash]").waitFor({ state: "detached" });
  await page.waitForTimeout(300);
  const metrics = await page.evaluate(async () => {
    const samples = [];
    for (let i = 0; i < 20; i++) {
      const t = performance.now();
      document.querySelectorAll("[data-message]")[i % 2].click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      document.body.getBoundingClientRect();
      samples.push(performance.now() - t);
    }
    samples.sort((a, b) => a - b);
    return {
      mounted: document.querySelectorAll("[data-message]").length,
      medianMs: samples[10],
      p95Ms: samples[18],
    };
  });
  console.log("288 messages, switching readers", metrics);
  if (process.env.MAIL_SHOT) await page.screenshot({ path: process.env.MAIL_SHOT });
  assert.ok(metrics.mounted < 25);
  assert.equal(editorRequests, 0);
  assert.equal(reads, 1);
  const search = page.getByLabel("Search mail", { exact: true });
  const all = page.getByLabel("Select all loaded matches");
  const count = (n) => page.getByText(n + " selected", { exact: true }).waitFor();
  const mark = button("Mark done");
  const undo = () => page.getByRole("button", { name: /^Undo/ }).last().click();
  const first = (i) =>
    messages
      .first()
      .getByText("Review " + i, { exact: true })
      .waitFor();
  await button("Select").click();
  assert.ok(await mark.isDisabled());
  await messages.first().click();
  await messages.nth(3).click({ modifiers: ["Shift"] });
  await messages.nth(1).click();
  await count(3);
  assert.equal(await all.evaluate((el) => el.indeterminate), true);
  if (process.env.MAIL_SHOT) await page.screenshot({ path: process.env.MAIL_SHOT + ".select.png" });
  await mark.click();
  await first(1);
  assert.deepEqual(writes, [{ ids: [id(0), id(2), id(3)], status: "done" }]);
  await undo();
  await first(0);
  assert.deepEqual(writes[1], { ids: writes[0].ids, status: "open" });
  assert.equal(reads, 1);

  await messages.first().click({ modifiers: ["Meta"] });
  await count(1);
  await search.fill("Review 28");
  await button("Select").click();
  await all.check();
  await count(9);
  reject = true;
  await mark.click();
  await page
    .getByRole("alert")
    .getByText(/Test failure/)
    .waitFor();
  await count(9);
  assert.deepEqual(writes.at(-1).ids, [28, 280, 281, 282, 283, 284, 285, 286, 287].map(id));
  reject = false;
  await page.keyboard.press("Escape");
  await button("Select").waitFor();
  await search.fill("");
  await messages.first().click();
  await page.keyboard.press("ArrowDown");
  await page.locator("article h1").getByText("Review 1", { exact: true }).waitFor();
  await page.locator("article").getByRole("button", { name: "Done", exact: true }).click();
  await page.getByText("1 message marked done").waitFor();
  await page.getByRole("navigation", { name: "Mail folders" }).getByText("Done", { exact: true }).click();
  await first(1);
  await button("Select").click();
  await all.check();
  await button("Reopen").click();
  await page.getByText("No messages here.").waitFor();
  assert.equal(reads, 1);
  await button("Inbox").click();
  await first(0);
  await button("Select").click();
  await messages.first().click();
  const scroller = page.locator("aside .overflow-y-auto");
  await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await messages.getByText("Review 287", { exact: true }).waitFor();
  await button("Load older mail").click();
  await messages.getByText("Review 288", { exact: true }).click();
  await count(2);
  await mark.click();
  await page.getByText("2 messages marked done", { exact: true }).waitFor();
  assert.deepEqual(writes.at(-1), { ids: [id(0), id(288)], status: "done" });
  await undo();
  await messages.getByText("Review 288", { exact: true }).waitFor();
  assert.equal(reads, 1);

  await button("Refresh mail").click();
  await scroller.evaluate((el) => (el.scrollTop = 0));
  await first(0);
  assert.equal(reads, 2);
  await page.getByRole("tab", { name: "Home", exact: true }).click();
  await messages.first().waitFor({ state: "detached" });
  let release;
  hold = new Promise((resolve) => (release = resolve));
  await page.getByRole("tab", { name: /^Mail/ }).click();
  await first(0); // Cache paints while the new workspace is still in flight.
  await button("Select").click();
  await messages.first().click();
  await mark.click();
  await first(1);
  assert.equal(reads, 3);
  release();
  await page.waitForTimeout(200);
  await first(1);
  await page.setViewportSize({ width: 320, height: 680 });
  await button("Select").click();
  await all.check();
  await count(287);
  assert.ok(await page.locator("aside").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await button("Cancel").click();
  await button("Compose").click();
  await page.locator(".tiptap").waitFor();
  assert.equal(editorRequests, 1);
  assert.deepEqual(errors, []);
  console.log(
    "Selection, range, Undo, failure, filters, keyboard, older mail, cache races and lazy compose passed.",
  );
} finally {
  await browser.close();
}
