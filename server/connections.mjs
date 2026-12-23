import { ConnectionError, extraPanel, settingsFor } from "./providers.mjs";
export {
  catalog as connections,
  ConnectionError,
  settingsFor as connectionSettings,
} from "./providers.mjs";

const cache = new WeakMap();
const limit = 5;
const count = (n, label) =>
  (n > limit ? limit + "+" : n) + " " + label + (n === 1 ? "" : "s");

function clean(value, settings) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    (settings.secret && value.includes(settings.secret))
  )
    throw new ConnectionError("The service returned unexpected data.");
  return value
    .trim()
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .slice(0, 200);
}
function number(id) {
  if (!Number.isSafeInteger(id) || id < 1)
    throw new ConnectionError("The service returned an invalid item.");
  return id;
}

async function json(response, id, mode) {
  if (!response.ok) {
    await response.body?.cancel();
    if (
      response.status === 429 ||
      response.headers.get("x-ratelimit-remaining") === "0"
    )
      throw new ConnectionError("Request limit reached. Try again later.");
    if ([401, 403].includes(response.status))
      throw new ConnectionError(
        "Check the access token and its read permissions.",
      );
    if (response.status === 404 && ["github", "gitea"].includes(id))
      throw new ConnectionError("Check the repository name and token access.");
    if (response.status === 404 && id === "homeassistant")
      throw new ConnectionError("Entity not found. Check the entity ID.");
    throw new ConnectionError("Check the server address and API path.");
  }
  if (mode === "empty") {
    await response.body?.cancel();
    return;
  }
  // Discard unexpected large responses before parsing, including compressed ones.
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 2 * 1024 * 1024)
      throw new ConnectionError("The service returned too much data.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function panel(id, settings, get) {
  if (id === "github") {
    const { repo } = settings;
    const url = "https://github.com/" + repo;
    const data = await get(
      "/repos/" +
        repo +
        "/pulls?state=open&sort=updated&direction=desc&per_page=6",
    );
    if (!Array.isArray(data)) throw Error();
    const rows = data.slice(0, limit).map((pr) => ({
      title: clean(pr.title, settings),
      note: repo + " #" + number(pr.number),
      href: url + "/pull/" + pr.number,
      value: pr.draft ? "Draft" : "Open",
    }));
    return {
      detail: count(data.length, "open pull request"),
      panel: { href: url + "/pulls", rows },
    };
  }
  if (id === "vikunja") {
    const query = new URLSearchParams({
      filter: "done = false && due_date > 1970-01-01",
      sort_by: "due_date",
      order_by: "asc",
      per_page: "6",
    });
    const tasks = await get("/api/v1/tasks?" + query);
    if (!Array.isArray(tasks)) throw Error();
    const upcoming = tasks
      .filter((t) => !t.done && Date.parse(t.due_date) > 0)
      .sort((a, b) => Date.parse(a.due_date) - Date.parse(b.due_date));
    const rows = upcoming.slice(0, limit).map((t) => ({
      title: clean(t.title, settings),
      due: Date.parse(t.due_date),
      href: settings.url + "/tasks/" + number(t.id),
    }));
    return {
      detail: count(upcoming.length, "scheduled task"),
      panel: { href: settings.url, rows },
    };
  }
  if (id !== "homeassistant")
    return extraPanel(id, settings, get, (value) => clean(value, settings));
  const results = await Promise.allSettled(
    settings.entities.map(async (entity) => {
      const item = await get("/api/states/" + entity);
      if (item.entity_id !== entity)
        throw new ConnectionError("Check the requested entity IDs.");
      const attributes = item.attributes ?? {};
      const unit = attributes.unit_of_measurement;
      return {
        title: clean(attributes.friendly_name || entity, settings),
        value:
          clean(item.state, settings) +
          (unit ? " " + clean(unit, settings) : ""),
        warning: ["unknown", "unavailable"].includes(item.state),
      };
    }),
  );
  if (results.every((r) => r.status === "rejected")) throw results[0].reason;
  const rows = results.map((r, i) =>
    r.status === "fulfilled"
      ? r.value
      : {
          title: settings.entities[i],
          value: "Unavailable",
          warning: true,
        },
  );
  const healthy = rows.filter((r) => !r.warning).length;
  return {
    detail: healthy + " of " + rows.length + " reporting",
    partial: healthy !== rows.length,
    incomplete: results.some((r) => r.status === "rejected"),
    panel: { href: settings.url, rows },
  };
}

// A replaced or disconnected configuration can never reuse the previous response.
// Concurrent dashboard loads share one request, including while a probe is slow.
export async function inspectConnection(id, settings, request, fresh = false) {
  const previous = cache.get(settings);
  const start = Date.now();
  if (previous && (previous.pending || (!fresh && previous.until > start)))
    return previous.result;
  const entry = { pending: true };
  const signal = AbortSignal.timeout(id === "enkrio" ? 12000 : 4500);
  const get = async (path, init = {}, mode = "json") =>
    json(
      await request(
        id,
        path,
        {
          ...init,
          signal,
          headers: {
            Accept: "application/json",
            "User-Agent": "Logios",
            ...init.headers,
          },
        },
        settings,
      ),
      id,
      mode,
    );
  entry.result = panel(id, settings, get)
    .then((data) => ({
      ...data,
      status: "up",
      checkedAt: Date.now(),
      latencyMs: Date.now() - start,
    }))
    .catch((error) => ({
      status: "down",
      checkedAt: Date.now(),
      detail:
        error instanceof ConnectionError
          ? error.message
          : "Check the server address and connection.",
    }))
    .then((result) => {
      entry.pending = false;
      entry.until =
        Date.now() + (["github", "enkrio"].includes(id) ? 120000 : 20000);
      return result;
    });
  cache.set(settings, entry);
  return entry.result;
}

// Suggest simple paths only. Never return sample values, headers or entire responses.
export async function discoverFields(input, request) {
  const settings = settingsFor("custom", {
    ...input,
    mode: "json",
    fields: "Sample = value",
  });
  const data = await json(
    await request(
      "custom",
      "",
      { headers: { Accept: "application/json", "User-Agent": "Logios" } },
      settings,
    ),
    "custom",
  );
  const paths = [];
  let budget = 500;
  function walk(value, parts) {
    if (--budget < 0 || parts.length > 8 || paths.length >= 40) return;
    if (value && typeof value === "object") {
      for (const key of Object.keys(value)) {
        if (budget <= 0 || paths.length >= 40) break;
        if (
          !/^[a-zA-Z0-9_-]{1,48}$/.test(key) ||
          /(pass(word|wd)?|secret|token|key|auth|cookie|credential|session|signature)/i.test(
            key,
          ) ||
          (settings.secret && key.includes(settings.secret))
        )
          continue;
        walk(value[key], [...parts, key]);
      }
    } else if (
      parts.length &&
      ["string", "number", "boolean"].includes(typeof value) &&
      String(value).trim() &&
      !(settings.secret && String(value).includes(settings.secret)) &&
      parts.join(".").length <= 160
    ) {
      paths.push(parts.join("."));
    }
  }
  walk(data, []);
  if (!paths.length)
    throw new ConnectionError(
      "No simple fields found. Enter a path manually or choose a different endpoint.",
    );
  return paths;
}
