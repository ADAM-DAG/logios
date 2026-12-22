import { randomUUID } from "node:crypto";
import { streamSSE } from "hono/streaming";
import { attachWidgets } from "./widgets.mjs";
import { activity } from "./push.mjs";
import { config, request } from "./plugins.mjs";

async function modelOptions() {
  const models = [];
  if (config("hermes")) models.push({ id: "hermes", label: "Hermes" });
  if (config("ollama")) {
    try {
      const response = await request("ollama", "/api/tags");
      if (response.ok)
        for (const { name } of (await response.json()).models) {
          if (typeof name === "string")
            models.push({ id: "local:" + name, label: name });
        }
    } catch {
      /* The dashboard still offers Hermes if Ollama is offline. */
    }
  }
  return { provider: "Logios", models, current: models[0]?.id, efforts: [] };
}
let session = randomUUID();
export function reset() {
  session = randomUUID();
}
const runs = new Map();
export async function complete(
  text,
  conversation,
  signal = AbortSignal.timeout(180000),
  images = [],
  choice,
) {
  if (choice && !(await modelOptions()).models.some((m) => m.id === choice))
    throw Error("Unavailable model");
  const selected = choice?.startsWith("local:") ? choice.slice(6) : null;
  const agent =
    !selected &&
    config("hermes") &&
    conversation &&
    (!images.length || !config("ollama"));
  const id = agent ? "hermes" : "ollama";
  if (!config(id)) throw Error("Not connected");
  const headers = { "Content-Type": "application/json" };
  if (agent) headers["X-Hermes-Session-Id"] = "logios-" + conversation;
  if (images.length && !agent) {
    const res = await request("ollama", "/api/chat", {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({
        model: selected || process.env.LOGIOS_VISION_MODEL || "qwen3-vl:2b",
        stream: false,
        think: false,
        messages: [
          {
            role: "user",
            content: text,
            images: images.map((image) => image.split(",")[1]),
          },
        ],
      }),
    });
    if (!res.ok) throw Error();
    const answer = (await res.json()).message?.content;
    if (!answer) throw Error();
    return answer;
  }
  const response = await request(id, "/v1/chat/completions", {
    method: "POST",
    signal,
    headers,
    body: JSON.stringify({
      model: agent
        ? "hermes-agent"
        : selected ||
          process.env.LOGIOS_MODEL ||
          "qwen3:4b-instruct-2507-q4_K_M",
      stream: false,
      ...(agent
        ? { model_options: { reasoning_effort: "none" } }
        : { think: false }),
      messages: [
        {
          role: "user",
          content: images.length
            ? [
                { type: "text", text },
                ...images.map((url) => ({
                  type: "image_url",
                  image_url: { url },
                })),
              ]
            : text,
        },
      ],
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
  function run(id, task, failure = "Check the agent and model in Services.") {
    if (typeof id !== "string" || !/^[-a-zA-Z0-9._]{1,120}$/.test(id))
      throw Error();
    if (runs.has(id)) return runs.get(id);
    if (runs.size >= 100) throw Error();
    const controller = new AbortController();
    const state = { text: "", done: false, failed: false };
    const job = { controller, state };
    runs.set(id, job);
    job.ready = Promise.resolve()
      .then(() =>
        task(AbortSignal.any([controller.signal, AbortSignal.timeout(600000)])),
      )
      .then((reply) => {
        state.text = reply;
      })
      .catch(() => {
        state.stopped = controller.signal.aborted;
        state.failed = !state.stopped;
        state.text = state.stopped ? "Stopped" : failure;
      })
      .finally(() => {
        state.done = true;
        void activity(job.device, state).catch(() => {});
        setTimeout(() => runs.delete(id), 600000).unref();
      });
    return job;
  }
  attachWidgets(app, run, complete);
  app.post("/api/chat", async (c) => {
    const {
      id,
      text,
      session: client,
      images = [],
      model,
    } = await c.req.json();
    if (
      typeof text !== "string" ||
      !Array.isArray(images) ||
      images.length > 4 ||
      images.some(
        (x) =>
          typeof x !== "string" ||
          x.length > 6000000 ||
          !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(x),
      ) ||
      (!images.length && !text.trim())
    )
      return c.json(
        { error: "Enter text or attach up to four JPEG, PNG or WebP images." },
        400,
      );
    return follow(
      c,
      run(
        id,
        (signal) =>
          complete(
            text || "Describe this image.",
            client || session,
            signal,
            images,
            model,
          ),
        images.length
          ? "Image processing failed. Check the vision model in Ollama."
          : undefined,
      ),
    );
  });
  app.post("/api/chat/runs/:id/activity", async (c) => {
    const job = runs.get(c.req.param("id"));
    if (!job) return c.notFound();
    const { env, token } = await c.req.json();
    if (
      !["sandbox", "production"].includes(env) ||
      !/^[a-f0-9]{32,256}$/i.test(token)
    )
      return c.json({ error: "Invalid activity" }, 400);
    job.device = { env, token };
    void activity(job.device, job.state).catch(() => {});
    return c.json({ ok: true });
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
  app.get("/api/chat/models", async (c) => c.json(await modelOptions()));
}
