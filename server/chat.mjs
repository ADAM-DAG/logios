import { randomUUID } from "node:crypto";
import { streamSSE } from "hono/streaming";
import { config, request } from "./plugins.mjs";

let session = randomUUID();
export function reset() {
  session = randomUUID();
}
const runs = new Map();
export async function complete(
  text,
  conversation,
  signal = AbortSignal.timeout(180000),
) {
  const agent = config("hermes") && conversation;
  const id = agent ? "hermes" : "ollama";
  if (!config(id)) throw Error("Not connected");
  const headers = { "Content-Type": "application/json" };
  if (agent) headers["X-Hermes-Session-Id"] = "logios-" + conversation;
  const response = await request(id, "/v1/chat/completions", {
    method: "POST",
    signal,
    headers,
    body: JSON.stringify({
      model: agent
        ? "hermes-agent"
        : process.env.LOGIOS_MODEL || "qwen3:4b-instruct-2507-q4_K_M",
      stream: false,
      ...(agent
        ? { model_options: { reasoning_effort: "none" } }
        : { think: false }),
      messages: [{ role: "user", content: text }],
    }),
  });
  if (!response.ok) throw Error();
  const reply = (await response.json()).choices[0].message.content;
  if (!reply || typeof reply !== "string") throw Error();
  return reply;
}
export function attach(app) {
  function follow(c, run) {
    if (!run) return c.json({ error: "Reply expired" }, 404);
    return streamSSE(c, async (stream) => {
      const send = (type) =>
        stream.writeSSE({ data: JSON.stringify({ type, ...run.state }) });
      await send("state");
      if (run.state.done) return;
      const timer = setInterval(
        () => stream.writeSSE({ data: '{"type":"beat"}' }).catch(() => {}),
        12000,
      );
      try {
        await run.ready;
        await send("done");
      } finally {
        clearInterval(timer);
      }
    });
  }
  app.post("/api/chat", async (c) => {
    const { id, text, session: client, images } = await c.req.json();
    if (
      !/^[\w.-]{1,120}$/.test(id) ||
      typeof text !== "string" ||
      !text.trim() ||
      images?.length
    )
      return c.json({ error: "Text messages only" }, 400);
    if (!runs.has(id)) {
      if (runs.size >= 100)
        return c.json({ error: "Too many recent requests" }, 429);
      const controller = new AbortController();
      const state = { text: "", done: false, failed: false };
      const run = { controller, state };
      runs.set(id, run);
      run.ready = complete(
        text,
        client || session,
        AbortSignal.any([controller.signal, AbortSignal.timeout(600000)]),
      )
        .then((reply) => {
          state.text = reply;
        })
        .catch(() => {
          state.failed = true;
          state.text = controller.signal.aborted
            ? "Stopped"
            : "Check the agent and model in Services.";
        })
        .finally(() => {
          state.done = true;
          setTimeout(() => runs.delete(id), 600000).unref();
        });
    }
    return follow(c, runs.get(id));
  });
  app.get("/api/chat/runs/:id", (c) => follow(c, runs.get(c.req.param("id"))));
  app.post("/api/chat/runs/:id/stop", (c) => {
    runs.get(c.req.param("id"))?.controller.abort();
    return c.json({ ok: true });
  });
  app.post("/api/chat/reset", (c) => {
    reset();
    return c.json({ ok: true });
  });
  app.get("/api/chat/models", (c) =>
    c.json({ provider: "Logios", models: [], efforts: [] }),
  );
}
