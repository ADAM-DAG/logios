import { readReply } from "./stream.mjs";
import { createHash, randomUUID } from "node:crypto";
import { streamSSE } from "hono/streaming";
import { mailAllowed } from "./mail.mjs";
import { attachWidgets } from "./widgets.mjs";
import { activity, pushPairing } from "./push.mjs";
import { config, request } from "./plugins.mjs";
import { state, persist } from "./state.mjs";
import { attachModels, resolveModel } from "./models.mjs";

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
  publish,
) {
  const task =
    conversation === undefined ? "mail" : images.length ? "vision" : "chat";
  const model = await resolveModel(task, choice);
  return generate(model, text, conversation, signal, images, publish);
}
export async function mailTask(account, draft, text) {
  if (!mailAllowed(account, draft)) throw Error("Mail access is off");
  const accessRevision = state.accessRevision;
  const route = state.routes?.mail;
  const model = await resolveModel("mail");
  if (accessRevision !== state.accessRevision || route !== state.routes?.mail ||
      !mailAllowed(account, draft)) throw Error("Mail access changed");
  return generate(model, text, "mail-" + randomUUID(), AbortSignal.timeout(180000), []);
}

async function generate(
  { id, settings, name },
  text,
  conversation,
  signal,
  images,
  publish,
) {
  const agent = id === "hermes";
  const headers = { "Content-Type": "application/json" };
  if (agent && conversation)
    headers["X-Hermes-Session-Id"] = "logios-" + conversation;
  if (images.length && id === "ollama") {
    const res = await request(
      "ollama",
      "/api/chat",
      {
        method: "POST",
        headers,
        signal,
        body: JSON.stringify({
          model: name,
          stream: !!publish,
          think: false,
          messages: [
            {
              role: "user",
              content: text,
              images: images.map((image) => image.split(",")[1]),
            },
          ],
        }),
      },
      settings,
    );
    if (!res.ok) throw Error();
    return readReply(res, publish);
  }
  const response = await request(
    id,
    id === "compatible" ? "/chat/completions" : "/v1/chat/completions",
    {
      method: "POST",
      signal,
      headers,
      body: JSON.stringify({
        model: name,
        ...(agent ? { tools: [], tool_choice: "none" } : {}),
        stream: !!publish,
        ...(id === "ollama" ? { think: false } : {}),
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
    },
    settings,
  );
  if (!response.ok) throw Error();
  return readReply(response, publish);
}
export function attach(app) {
  // Only test the saved chat destination. Keep the probe out of conversations,
  // history, mail and widgets, and never return provider errors or responses.
  app.post("/api/models/test", async (c) => {
    const { id } = await c.req.json();
    const routes = state.routes;
    const changed = () =>
      c.json({ error: "Chat settings changed. Refresh and retry." }, 409);
    let model;
    try {
      model = await resolveModel("chat");
    } catch {
      return c.json(
        { error: "Select an available chat model and save AI defaults first." },
        422,
      );
    }
    if (model.route !== id || routes !== state.routes) return changed();
    let passed = false;
    try {
      const reply = await generate(
        model,
        "Reply with only the word LOGIOS. Do not use any tools.",
        randomUUID(),
        AbortSignal.timeout(180000),
        [],
      );
      passed = /^logios[.!]?$/i.test(reply.trim());
    } catch {
      /* Report a failed check without leaking upstream details. */
    }
    if (config(model.id) !== model.settings || state.routes !== routes)
      return changed();
    if (passed) state.chatTest = { id, name: model.name, at: Date.now() };
    else delete state.chatTest;
    persist();
    return passed
      ? c.json({ ok: true })
      : c.json(
          {
            error:
              "No matching reply. Check the model, provider sign-in and gateway settings, then retry.",
          },
          422,
        );
  });
  function follow(c, run) {
    if (!run) return c.json({ error: "Reply expired" }, 404);
    return streamSSE(c, async (stream) => {
      const send = (type) =>
        stream.writeSSE({ data: JSON.stringify({ type, ...run.state }) });
      let offset = run.state.text.length;
      const finished = run.state.done;
      await send("state");
      if (finished) return;
      if (run.state.done) {
        await send("done");
        return;
      }
      let heartbeat = Date.now();
      while (!run.state.done && !stream.aborted && !stream.closed) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        if (run.state.done) break;
        const text = run.state.text.slice(offset);
        if (text) {
          offset += text.length;
          await stream.writeSSE({
            data: JSON.stringify({ type: "delta", text }),
          });
          heartbeat = Date.now();
        } else if (Date.now() - heartbeat > 12000) {
          await stream.writeSSE({ data: '{"type":"beat"}' });
          heartbeat = Date.now();
        }
      }
      if (!stream.aborted && !stream.closed) await send("done");
    });
  }
  const runKey = (c, id) => (c.get("client") || "local") + ":" + id;
  function run(
    c,
    id,
    task,
    failure = "Check your connection and AI defaults in Services.",
  ) {
    if (typeof id !== "string" || !/^[-a-zA-Z0-9._]{1,120}$/.test(id))
      throw Error();
    const key = runKey(c, id);
    if (runs.has(key)) return runs.get(key);
    if (runs.size >= 100) throw Error();
    const controller = new AbortController();
    const state = { text: "", done: false, failed: false };
    const job = { controller, state };
    runs.set(key, job);
    job.ready = Promise.resolve()
      .then(() =>
        task(
          AbortSignal.any([controller.signal, AbortSignal.timeout(600000)]),
          (text) => {
            state.text = text;
          },
        ),
      )
      .then((reply) => {
        state.text = reply;
      })
      .catch(() => {
        state.stopped = controller.signal.aborted;
        state.failed = !state.stopped;
        state.text = state.stopped
          ? state.text || "Stopped"
          : [state.text, failure].filter(Boolean).join("\n\n");
      })
      .finally(() => {
        state.done = true;
        void activity(job.device, state).catch(() => {});
        setTimeout(() => runs.delete(key), 600000).unref();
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
        c,
        id,
        (signal, publish) =>
          complete(
            text || "Describe this image.",
            createHash("sha256").update(runKey(c, client || session)).digest("hex"),
            signal,
            images,
            model,
            publish,
          ),
        images.length
          ? "Image processing failed. Check image support and AI defaults."
          : undefined,
      ),
    );
  });
  app.post("/api/chat/runs/:id/activity", async (c) => {
    const job = runs.get(runKey(c, c.req.param("id")));
    if (!job) return c.notFound();
    const { env, token } = await c.req.json();
    if (
      !["sandbox", "production"].includes(env) ||
      !/^[a-f0-9]{32,256}$/i.test(token)
    )
      return c.json({ error: "Invalid activity" }, 400);
    job.device = { env, token, pairing: pushPairing() };
    void activity(job.device, job.state).catch(() => {});
    return c.json({ ok: true });
  });
  app.get("/api/chat/runs/:id", (c) => follow(c, runs.get(runKey(c, c.req.param("id")))));
  app.post("/api/chat/runs/:id/stop", (c) => {
    runs.get(runKey(c, c.req.param("id")))?.controller.abort();
    return c.json({ ok: true });
  });
  app.post("/api/chat/reset", (c) => {
    reset();
    return c.json({ ok: true });
  });
  attachModels(app);
}
