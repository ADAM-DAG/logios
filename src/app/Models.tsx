import { useState, useEffect } from "react";
import { ArrowDownToLine } from "lucide-react";
import { Button } from "@/ui";

const tasks = {
  chat: "Chat and widgets",
  vision: "Photos",
  mail: "Mail summaries and drafts",
};
type Task = keyof typeof tasks;
export type AI = {
  models: { id: string; label: string }[];
  routes: Record<Task, string>;
  download: boolean;
  needsStarter: boolean;
};
export function describe(ai: AI, id: string) {
  return id === "off"
    ? "Off"
    : (ai.models.find((m) => m.id === id)?.label ?? "Unavailable");
}
const field =
  "block bg-bg w-full min-w-0 border border-line rounded-md px-2 py-2 mt-1 text-base text-t1";
export function Models({
  ai,
  change,
  refresh,
}: {
  ai: AI;
  change: (path: string, body: object, method: string) => Promise<unknown>;
  refresh: () => void;
}) {
  const [routes, setRoutes] = useState(ai.routes);
  const routeKey = JSON.stringify(ai.routes);
  useEffect(() => {
    setRoutes(JSON.parse(routeKey));
  }, [routeKey]);
  const [busy, setBusy] = useState("");
  const [feedback, tell] = useState("");
  const [name, setName] = useState("");
  const mailAgent =
    routes.mail === "hermes" || routes.mail.startsWith("hermes:");
  async function submit(download = false) {
    if (
      download &&
      !confirm(
        "Download " +
          name.trim() +
          " on the Docker host? This can use several GB of disk space.",
      )
    )
      return;
    if (
      !download &&
      mailAgent &&
      routes.mail !== ai.routes.mail &&
      !confirm(
        "Only use a trusted Hermes profile with tools disabled for mail. Messages may contain malicious instructions. Is this profile ready?",
      )
    )
      return;
    setBusy(download ? "download" : "save");
    tell("");
    try {
      if (download) {
        await change("models/download", { name: name.trim() }, "POST");
        setName("");
        tell("Downloaded. Choose where to use the model above.");
      } else {
        await change("models", routes, "PUT");
        tell("AI defaults saved");
      }
      refresh();
    } catch (e) {
      tell((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      {ai.needsStarter && (
        <p className="text-t2">
          Bundled Hermes needs its starter model unless you configured it
          separately. Download a model below and select it directly, or connect
          an existing gateway.
        </p>
      )}
      {ai.models.length ? (
        <>
          <p className="text-t2">
            The chat picker can override these defaults for text and photos.
            Choose a vision model for photos.
          </p>
          {(Object.keys(tasks) as Task[]).map((task) => (
            <label key={task} className="min-w-0">
              {tasks[task]}
              <select
                aria-label={tasks[task]}
                className={field}
                disabled={!!busy}
                value={routes[task]}
                onChange={(e) => {
                  setRoutes({ ...routes, [task]: e.target.value });
                  tell("");
                }}
              >
                <option value="off">
                  {task === "chat" ? "No default" : "Off"}
                </option>
                {describe(ai, routes[task]) === "Unavailable" && (
                  <option disabled value={routes[task]}>
                    Unavailable · choose another model
                  </option>
                )}
                {ai.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <p className="text-t2">
            {routes.mail === "off"
              ? "Mail stays out of AI requests. You can still write replies yourself."
              : "When you ask for a summary or draft, the selected service receives the email text. Its provider may store data or charge for usage."}
          </p>
          {mailAgent && (
            <p className="text-warn">
              Use a trusted Hermes profile with tools disabled for mail.
            </p>
          )}
          <Button
            variant="solid"
            size="md"
            className="justify-self-start"
            disabled={!!busy}
            onClick={() => void submit()}
          >
            {busy === "save" ? "Saving…" : "Save AI defaults"}
          </Button>
        </>
      ) : (
        <p className="text-t2">
          Connect Hermes, Ollama or an OpenAI-compatible server under Your
          services to choose models.
        </p>
      )}
      {ai.download && (
        <form
          className="grid gap-2 border-t border-line pt-3 min-w-0"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(true);
          }}
        >
          <label>
            Download a local model
            <input
              required
              disabled={!!busy}
              className={field}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="gemma3:1b"
            />
          </label>
          <p className="text-t2">
            Enter a tag from the{" "}
            <a
              className="underline"
              target="_blank"
              rel="noreferrer"
              href="https://ollama.com/library"
            >
              Ollama library ↗
            </a>
            . Check its size and license first. Hermes keeps its own model
            setting.
          </p>
          <Button
            type="submit"
            className="justify-self-start"
            disabled={!!busy || !name.trim()}
          >
            <ArrowDownToLine size={14} />
            {busy === "download" ? "Downloading…" : "Download"}
          </Button>
        </form>
      )}
      {feedback && <p role="status">{feedback}</p>}
    </>
  );
}
