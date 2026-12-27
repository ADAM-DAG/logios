import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

test("FreeScout preview, atomic repeat imports, file safety, status and signed-send queue", async () => {
  process.env.LOGIOS_HOME = mkdtempSync(join(tmpdir(), "logios-history-"));
  const { state, save, randomKey } = await import("../server/state.mjs");
  const { attachHistory, historySummary, historyPath, queueHistoryCopy } =
    await import("../server/history.mjs");
  save("owner", randomKey());
  const rows = [
    { format: "logios-freescout-1", excluded: 1 },
    {
      kind: "case",
      id: 2,
      number: 84,
      status: 2,
      state: 2,
      customer: "tester@example.org",
      subject: "Proof",
      mailbox: "studio@example.org",
      stamp: 1000,
    },
    {
      kind: "message",
      id: 4,
      parent: 2,
      type: 1,
      state: 2,
      body: "<p>Ready &amp; <a href='https://example.org'>printed</a></p><script>do not render</script>",
      mid: "sample@example.org",
      stamp: 1000,
    },
    {
      kind: "message",
      id: 5,
      parent: 2,
      type: 3,
      state: 2,
      body: "INTERNAL only",
      stamp: 1002,
    },
    {
      kind: "message",
      id: 6,
      parent: 2,
      type: 2,
      state: 1,
      body: "Unsent",
      stamp: 1003,
    },
    {
      kind: "file",
      id: 8,
      parent: 4,
      name: "../test\n.txt",
      size: 5,
      data: "UHJvb2Y=",
    },
    { end: { case: 1, message: 3, file: 1 } },
    { complete: true },
  ];
  const run = (mode = "apply", records = rows, policy = "strict") =>
    spawnSync(
      process.execPath,
      ["server/import-mail.mjs", "fixture", mode, policy],
      {
        input: records.map((row) => JSON.stringify(row)).join("\n") + "\n",
        encoding: "utf8",
      },
    );
  const preview = run("preview");
  assert.equal(preview.status, 0, preview.stderr);
  assert(!existsSync(historyPath));
  assert.equal(historySummary(), null);
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const api = new Hono();
  attachHistory(api);
  const call = (path, body, method = "POST") =>
    api.request(
      "/api/history/" + path,
      body ? { method, body: JSON.stringify(body) } : {},
    );
  const get = async () => (await call("fixture:2")).json();
  const thread = await get();
  assert.equal(thread.status, "waiting");
  assert.equal(thread.canReply, false);
  assert.deepEqual(
    thread.messages.map((m) => m.kind),
    ["incoming", "note", "draft"],
  );
  assert.equal(
    thread.messages[0].text,
    "Ready & printed (https://example.org)",
  );
  assert.equal(Object.keys(state.drafts).length, 0);
  const file = await call("files/fixture:8");
  assert.equal(await file.text(), "Proof");
  assert(!file.headers.get("content-disposition").includes("/"));
  assert.equal(file.headers.get("content-type"), "application/octet-stream");
  assert.equal(
    (await (await call("search", { q: "internal" })).json()).total,
    1,
  );
  assert.equal((await (await call("search", { q: "%" })).json()).total, 0);
  assert.equal(
    (await call("fixture:2/status", { status: "done" }, "PUT")).status,
    200,
  );
  assert.equal(run().status, 0);
  assert.equal((await get()).status, "done");
  assert.equal(historySummary().total, 1);
  assert.equal(historySummary().messages, 3);
  assert.equal(historySummary().files, 1);
  const changed = structuredClone(rows);
  changed[1].subject = "Changed";
  assert.notEqual(run("apply", changed.slice(0, -1)).status, 0);
  changed[5].data = null;
  assert.notEqual(run("apply", changed).status, 0);
  assert.equal((await get()).subject, "Proof");
  assert.equal(run("apply", changed, "allow").status, 0);
  assert.equal((await get()).subject, "Changed");
  assert.equal(await (await call("files/fixture:8")).text(), "Proof");
  changed[1].customer = "other@example.org";
  assert.notEqual(run("apply", changed, "allow").status, 0);
  assert.equal((await call("fixture:2/draft", { body: "Hello" })).status, 409);
  state.accounts = [{ host: "mail.example.org", user: "studio@example.org" }];
  assert.equal(
    (await call("fixture:2/draft", { body: "Hello", to: "other@example.org" }))
      .status,
    200,
  );
  const [draft] = Object.values(state.drafts);
  assert.equal(draft.to, "tester@example.org");
  assert.equal(draft.inReplyTo, "<sample@example.org>");
  assert.equal(draft.text, "Hello");
  queueHistoryCopy(draft, "Sent copy");
  assert.equal(historySummary().messages, 4);
  assert.equal(historySummary().messages, 4);
  assert.equal((await get()).status, "waiting");
  assert.equal(run().status, 0);
  assert.equal((await get()).messages.at(-1).text, "Sent copy");
});
