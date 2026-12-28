import assert from "node:assert/strict";
import { test } from "node:test";
import { staticMarkup } from "../src/ui/staticMarkup.ts";
import { webLink, imageSource } from "../src/features/chat/media.ts";
import { chatRequest, retryPlan } from "../src/lib/chatRetry.ts";
import { streamChat, LostReply } from "../src/lib/api.ts";

test("chat retries match a completed failure by run and preserve the selected model", () => {
  const mine = { id: "q", runId: "run", role: "me", request: chatRequest("local"), parts: [{ type: "text", text: "First" }] };
  const other = { ...mine, id: "q2", runId: "other", parts: [{ type: "text", text: "Second" }] };
  const answer = { id: "a", runId: "run", role: "hermes", error: true };
  const chat = [mine, { id: "feed", role: "hermes" }, other, answer];
  assert.deepEqual(retryPlan(chat, answer.id, "local"), { kind: "text", id: "q", text: "First" });
  assert.deepEqual(retryPlan(chat, answer.id, "different"), { kind: "changed" });
  for (const change of [{ error: false }, { streaming: true }, { runId: undefined }, { role: "me" }]) {
    assert.equal(retryPlan([mine, { ...answer, ...change }], answer.id, "local"), undefined);
  }
  assert.equal(retryPlan([other, answer], answer.id, "local"), undefined);
});

test("photo captions, approvals and unmarked legacy requests cannot be replayed as chat", () => {
  const failed = { id: "a", runId: "r", role: "hermes", error: true };
  const mine = { id: "q", runId: "r", role: "me", parts: [{ type: "text", text: "Review this" }] };
  assert.equal(retryPlan([mine, failed], failed.id, ""), undefined);
  const photo = chatRequest("vision", ["photo-data"]);
  const approval = chatRequest("", undefined, true);
  assert.deepEqual(photo, { kind: "photo" });
  assert.deepEqual(approval, { kind: "approval" });
  for (const request of [photo, approval]) {
    const restored = JSON.parse(JSON.stringify([{ ...mine, request }, failed]));
    assert.deepEqual(retryPlan(restored, failed.id, ""), request);
  }
  assert.deepEqual(chatRequest(undefined, []), { kind: "text", model: "" });
});

test("mail access resumes only the latest question for the reviewed model", () => {
  const mine = { id: "q", runId: "r", role: "me", request: chatRequest(""), parts: [{ type: "text", text: "Inbox" }] };
  const reply = { id: "a", runId: "r", role: "hermes", mail: { allow: "local" } };
  assert.equal(retryPlan([mine, reply], "a", ""), undefined);
  assert.equal(retryPlan([mine, reply], "a", "", "remote"), undefined);
  assert.equal(retryPlan([mine, reply, { id: "later" }], "a", "", "local"), undefined);
  assert.deepEqual(retryPlan([mine, reply], "a", "", "local"), { kind: "text", id: "q", text: "Inbox" });
});

test("an ambiguous chat POST is followed by run ID without replaying the request", async (t) => {
  const calls = [];
  const responses = [
    new Error("Connection dropped"),
    new Response('data: {"type":"done","text":"ok"}\n\n'),
    new Response("", { status: 502 }),
    new Response("", { status: 404 }),
    new Response("", { status: 409 }),
  ];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    calls.push([path, init?.method ?? "GET"]);
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response ?? new Response("", { status: 400 });
  });
  const events = [];
  globalThis.window = { setTimeout: (callback) => queueMicrotask(callback) };
  t.after(() => { delete globalThis.window; });
  await streamChat("Caption", "r1", (event) => events.push(event), ["photo"], "vision");
  assert.deepEqual(events, [{ type: "done", text: "ok" }]);
  await assert.rejects(streamChat("Allow once", "r2", () => {}, undefined, "", "previous", true), LostReply);
  await assert.rejects(streamChat("Expired", "r3", () => {}), LostReply);
  assert.deepEqual(calls, [
    ["/api/chat", "POST"], ["/api/chat/runs/r1", "GET"],
    ["/api/chat", "POST"], ["/api/chat/runs/r2", "GET"],
    ["/api/chat", "POST"],
  ]);
});

test("chat markup contains only inert text and formatting", () => {
  const output = staticMarkup('<body><meta http-equiv="refresh" content="1"><script>hidden</script>' +
    '<style>hidden</style><p class="hidden" onclick="hidden">Hello <strong>there</strong></p>' +
    '<iframe></iframe><svg><text>hidden</text></svg><a href="https://example.org">label</a></body>');
  assert.deepEqual(output, [
    { tag: "p", children: ["Hello ", { tag: "strong", children: ["there"] }] },
    "label",
  ]);
  assert.equal(staticMarkup("x".repeat(130_000))[0], "Preview too large.");
  assert(staticMarkup("<br>".repeat(5000)).length <= 4096);
});

test("chat images do not send local paths or make automatic third-party requests", () => {
  assert.equal(imageSource("data:image/png;base64,QQ==").kind, "inline");
  assert.equal(imageSource("https://example.org/image.jpg").kind, "link");
  for (const ref of ["file:///tmp/image.jpg", "/tmp/image.jpg", "data:image/svg+xml;base64,QQ==",
    "http://example.org/image.jpg", "/api/media/file?path=test", "https://name@example.org/"]) {
    assert.equal(imageSource(ref), null);
  }
  assert.equal(webLink("logios://mail"), null);
  assert.equal(webLink("https://example.org/").hostname, "example.org");
});
