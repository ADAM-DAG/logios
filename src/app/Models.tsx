import { useState, useEffect } from "react";
import { ArrowDownToLine, MessageCircle } from "lucide-react";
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
  starterTag: string | null;
  chatStatus: "off" | "unselected" | "unavailable" | "untested" | "tested";
  testedAt: number | null;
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
  openService,
  change,
  refresh,
}: {
  ai: AI;
  openService: (id: string) => void;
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
  async function testChat() {
    if (
      !confirm(
        "Send a short test prompt to " +
          describe(ai, routes.chat) +
          "? Your provider may charge for a reply.",
      )
    )
      return;
    setBusy("test");
    tell("");
    try {
      await change("models/test", { id: routes.chat }, "POST");
      tell("Chat test passed");
    } catch (e) {
      tell((e as Error).message);
    } finally {
      refresh();
      setBusy("");
    }
  }
  async function submit(download = "") {
    if (
      download &&
      !confirm(
        "Download " +
          download +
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
        await change("models/download", { name: download }, "POST");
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
      {ai.needsStarter && ai.starterTag && (
        <div className="grid gap-2 min-w-0">
          <p className="text-t2">
            The default Hermes profile needs{" "}
            <span className="font-mono text-t1 break-all">{ai.starterTag}</span>
            . Download it here, choose another model directly or connect your
            own gateway under Hermes.
          </p>
          <Button
            className="justify-self-start"
            disabled={!!busy}
            onClick={() => void submit(ai.starterTag!)}
          >
            <ArrowDownToLine size={14} /> Download Hermes model
          </Button>
        </div>
      )}
      {(!ai.models.length || ai.needsStarter) && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => openService("hermes")}>Connect Hermes</Button>
          <Button onClick={() => openService("ollama")}>Connect Ollama</Button>
          <Button onClick={() => openService("compatible")}>
            Other provider
          </Button>
        </div>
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
                  <option
                    key={m.id}
                    value={m.id}
                    disabled={ai.needsStarter && m.id === "hermes"}
                  >
                    {ai.needsStarter && m.id === "hermes"
                      ? m.label + " (download model)"
                      : m.label}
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
          <div className="flex flex-wrap gap-2">
            <Button
              variant="solid"
              size="md"
              className="justify-self-start"
              disabled={!!busy}
              onClick={() => void submit()}
            >
              {busy === "save" ? "Saving…" : "Save AI defaults"}
            </Button>
            <Button
              size="md"
              disabled={
                !!busy ||
                routes.chat !== ai.routes.chat ||
                routes.chat === "off" ||
                describe(ai, routes.chat) === "Unavailable"
              }
              onClick={() => void testChat()}
            >
              <MessageCircle size={14} />
              {busy === "test" ? "Testing…" : "Test chat"}
            </Button>
          </div>
          <p className="text-t2">
            {routes.chat !== ai.routes.chat
              ? "Save your choice before testing chat."
              : ai.testedAt
                ? "Last test passed · " + new Date(ai.testedAt).toLocaleString()
                : routes.chat === "off"
                  ? "Choose a chat model to enable the reply test."
                  : "Test chat sends a short prompt in a separate session. Provider fees may apply."}
          </p>
        </>
      ) : (
        <p className="text-t2">
          No models available. Connect a provider to choose models for chat,
          photos and mail.
        </p>
      )}
      {ai.download && (
        <form
          className="grid gap-2 border-t border-line pt-3 min-w-0"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(name.trim());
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
