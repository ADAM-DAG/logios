import { state, persist } from "./state.mjs";
import { config, inspect, managed, request } from "./plugins.mjs";

const providers = ["hermes", "ollama", "compatible"];
const tasks = ["chat", "vision", "mail"];
const localChat = process.env.LOGIOS_MODEL || "qwen3:4b-instruct-2507-q4_K_M";
const localVision = process.env.LOGIOS_VISION_MODEL || "qwen3-vl:2b";

function provider(id) {
  if (id === "hermes" || id.startsWith("hermes:")) return "hermes";
  if (id.startsWith("local:")) return "ollama";
  if (id.startsWith("compatible:")) return "compatible";
}

export function resetRoutes(id) {
  if (!providers.includes(id)) return;
  if (state.chatTest && provider(state.chatTest.id) === id)
    delete state.chatTest;
  for (const task of tasks)
    if (provider(state.routes?.[task] || "") === id) state.routes[task] = "off";
}

function options(service) {
  if (!service?.models) return [];
  return service.models.map((name, i) => {
    const primary = service.id === "hermes" && i === 0;
    const prefix = service.id === "ollama" ? "local" : service.id;
    return {
      id: primary ? "hermes" : prefix + ":" + name,
      label: primary ? "Hermes · default" : service.name + " · " + name,
      name,
    };
  });
}
const catalog = () => Promise.all(providers.map((id) => inspect(id)));

export function modelOptions(services) {
  const models = services.flatMap(options);
  const local = models.filter((m) => provider(m.id) === "ollama");
  const starter = local.find((m) => m.name === localChat)?.id;
  const vision = local.find((m) => m.name === localVision)?.id;
  const download = !!managed.ollama && managed.ollama === config("ollama");
  const needsStarter =
    download &&
    !starter &&
    !!managed.hermes &&
    managed.hermes === config("hermes");

  let chat = "off";
  if (config("hermes") && !needsStarter) chat = "hermes";
  else if (config("ollama"))
    chat = starter ?? (local.length === 1 ? local[0].id : "off");
  else if (models.length === 1) chat = models[0].id;

  // Direct external connections never receive mail or images by default.
  const routes = {
    chat,
    vision: (download && vision) || "off",
    mail: (download && starter) || "off",
    ...state.routes,
  };
  const selected = models.find((m) => m.id === routes.chat);
  const testedAt =
    selected &&
    state.chatTest?.id === selected.id &&
    state.chatTest.name === selected.name
      ? state.chatTest.at
      : null;
  return {
    provider: "Logios",
    models,
    routes,
    current: routes.chat === "off" ? null : routes.chat,
    efforts: [],
    download,
    needsStarter,
    starterTag: needsStarter ? localChat : null,
    chatStatus:
      routes.chat === "off"
        ? state.routes?.chat === "off"
          ? "off"
          : "unselected"
        : !selected
          ? "unavailable"
          : testedAt
            ? "tested"
            : "untested",
    testedAt,
  };
}

// Never retry a private request with a different provider.
export async function resolveModel(task, override) {
  const choice = override || state.routes?.[task];
  if (choice === "off") throw Error("Choose a model in AI defaults.");
  const connected = providers.map((id) => config(id));
  if (choice && !provider(choice)) throw Error("Unknown model");
  const services = choice ? [await inspect(provider(choice))] : await catalog();
  if (providers.some((id, i) => config(id) !== connected[i]))
    throw Error("Connection changed");
  const { models, routes } = modelOptions(services);
  const selected = choice || routes[task];
  const model = models.find((m) => m.id === selected);
  if (!model) throw Error("Model unavailable");
  const id = provider(selected);
  return { id, settings: config(id), name: model.name, route: selected };
}

let pulling = false;
export function attachModels(app) {
  app.get("/api/chat/models", async (c) =>
    c.json(modelOptions(await catalog())),
  );
  app.put("/api/models", async (c) => {
    const input = await c.req.json();
    const available = (await catalog()).flatMap(options);
    const routes = {};
    for (const task of tasks) {
      const choice = input[task];
      if (choice !== "off" && !available.some((m) => m.id === choice))
        return c.json(
          { error: "Choose an available model or Off for each task." },
          422,
        );
      routes[task] = choice;
    }
    if (state.chatTest?.id !== routes.chat) delete state.chatTest;
    state.routes = routes;
    persist();
    return c.json({ ok: true });
  });
  app.post("/api/models/download", async (c) => {
    const { name } = await c.req.json();
    if (!managed.ollama || config("ollama") !== managed.ollama)
      return c.json(
        { error: "Downloads require the bundled Ollama service." },
        403,
      );
    if (
      typeof name !== "string" ||
      !/^[a-z0-9][a-z0-9_-]{0,62}(:[a-z0-9][a-z0-9_.-]{0,95})?$/i.test(name) ||
      /cloud/i.test(name)
    )
      return c.json(
        {
          error:
            "Enter a local model name from the Ollama library, such as gemma3:1b.",
        },
        400,
      );
    if (pulling)
      return c.json({ error: "A download is already running." }, 409);
    pulling = true;
    try {
      const res = await request("ollama", "/api/pull", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(3600000),
        body: JSON.stringify({ model: name, stream: false }),
      });
      if (!res.ok || (await res.json()).status !== "success") throw Error();
      return c.json({ ok: true });
    } catch {
      return c.json(
        {
          error:
            "Download failed. Check the model tag, disk space and network, then retry.",
        },
        422,
      );
    } finally {
      pulling = false;
    }
  });
}
