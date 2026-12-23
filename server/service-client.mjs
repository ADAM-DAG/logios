// Runs beside the board. No credentials in arguments, terminal output or URLs.
import { readFileSync } from "node:fs";
import { createHmac, randomBytes } from "node:crypto";
import { key } from "./state.mjs";
import { cardId } from "./providers.mjs";

async function run() {
  const [action, id, replace] = process.argv.slice(2);
  if (action !== "list" && !cardId(id)) throw Error();
  const input = ["test", "save", "report", "discover"].includes(action)
    ? JSON.parse(readFileSync(0, "utf8"))
    : undefined;
  const port = Number(process.env.PORT || 8787);
  // Verify a matching board is listening before sending a session or credential.
  const base = "http://127.0.0.1:" + port + "/api/";
  const challenge = randomBytes(32).toString("hex");
  const check = await fetch(base + "health?challenge=" + challenge, {
    redirect: "error",
    signal: AbortSignal.timeout(3000),
  });
  if (
    !check.ok ||
    (await check.json()).proof !==
      createHmac("sha256", key())
        .update("service-check:" + challenge)
        .digest("hex")
  )
    throw Error();
  const expiry = String(Date.now() + 30000);
  const signature = createHmac("sha256", key())
    .update("web:" + expiry)
    .digest("hex");
  const path =
    action === "discover"
      ? "services/discover"
      : action === "list"
        ? "services"
        : action === "report"
          ? "reports/restic"
          : ["hide", "show"].includes(action)
            ? "home/connections/" + id
            : "services/" + id;
  const query = new URLSearchParams();
  if (action === "test") query.set("test", "1");
  if (replace) query.set("replace", replace);
  const response = await fetch(base + path + "?" + query, {
    method:
      action === "discover"
        ? "POST"
        : action === "list"
          ? "GET"
          : action === "remove"
            ? "DELETE"
            : "PUT",
    headers: {
      "Content-Type": "application/json",
      Cookie: "logios=" + expiry + "." + signature,
    },
    redirect: "error",
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify(
      ["hide", "show"].includes(action)
        ? { visible: action === "show" }
        : input,
    ),
  });
  const data = await response.json();
  if (!response.ok)
    return {
      ok: false,
      error: data.error || "Check the service ID and configuration.",
    };
  if (action === "discover") return { ok: true, paths: data.paths };
  if (action === "list")
    return {
      ok: true,
      installed: data.services
        .filter((s) => s.installed)
        .map((s) => ({ id: s.id, ...s.installed })),
      services: data.services
        .filter((s) => cardId(s.id) && (s.status !== "unknown" || s.paused))
        .map((s) => ({
          id: s.id,
          name: s.name,
          status: s.paused
            ? "paused"
            : s.shortcut
              ? "shortcut"
              : s.partial
                ? "partial"
                : s.status,
          visible: data.preferences.cards.find((c) => c.id === s.id)?.visible,
        })),
    };
  return { ok: true, id: data.id ?? id, action, partial: data.partial };
}
try {
  const result = await run();
  console.log(JSON.stringify(result));
  process.exitCode = result.ok ? 0 : 1;
} catch {
  console.log(
    JSON.stringify({
      ok: false,
      error: "Check the running board, local port and JSON input.",
    }),
  );
  process.exitCode = 1;
}
