import { useState, useEffect, type FormEvent } from "react";
import {
  AudioLines,
  Boxes,
  ChevronRight,
  Mail,
  MessageCircle,
  Network,
  RefreshCw,
} from "lucide-react";
import { Button, Card, Mark, Wordmark } from "@/ui";
import { startLiveSync } from "@/lib/store";
import { App } from "./App";

type Service = {
  id: string;
  name: string;
  status: "unknown" | "up" | "down";
  managed: boolean;
  detail: string;
};
const icons: Record<string, typeof Mail> = {
  mail: Mail,
  hermes: MessageCircle,
  ollama: Boxes,
  n8n: Network,
  speech: AudioLines,
};
const field =
  "w-full bg-bg border border-line rounded-md px-3 py-2 text-base placeholder:text-t3";
async function change(path: string, body: object = {}, method = "POST") {
  const r = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error((await r.json()).error || "Connection failed");
  return r.json();
}

function Connection({ item, refresh }: { item: Service; refresh: () => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const Icon = icons[item.id];
  const mail = item.id === "mail";
  async function save(values: object, method: string) {
    setBusy(true);
    setError("");
    try {
      await change("services/" + item.id, values, method);
      setOpen(false);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button
        className="flex items-center px-4 py-4 gap-3 w-full text-left hover:bg-card-hover"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon size={19} className="text-t2 shrink-0" strokeWidth={1.6} />
        <span className="flex-1">
          <span className="block font-medium">{item.name}</span>
          <span className="block text-xs text-t3">{item.detail}</span>
        </span>
        <span className="flex items-center gap-2 text-xs text-t2">
          {item.status !== "unknown" && (
            <span
              className={
                "size-1.5 rounded-full " +
                (item.status === "up" ? "bg-ok" : "bg-warn")
              }
            />
          )}
          {item.status === "up"
            ? "Connected"
            : item.status === "down"
              ? "Offline"
              : "Connect"}
          <ChevronRight className={open ? "rotate-90" : ""} size={14} />
        </span>
      </button>
      {open && (
        <form
          className="grid gap-3 px-5 pb-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save(Object.fromEntries(new FormData(e.currentTarget)), "PUT");
          }}
        >
          {item.managed && (
            <p className="text-t2 text-sm">
              Managed by Docker Compose.{" "}
              {item.id === "n8n"
                ? "Use the n8n editor on port 5679 to create workflows. Add an API key to show active workflow counts."
                : "Enter another server to override this connection."}
            </p>
          )}
          {mail ? (
            <>
              <p className="text-sm text-t2">
                IMAP over TLS on port 993. The latest 25 messages are read
                without changing their flags. Saving a different account clears
                local drafts and triage.
              </p>
              <input
                required
                className={field}
                name="host"
                aria-label="IMAP host"
                placeholder="imap.example.org"
              />
              <input
                required
                className={field}
                name="user"
                aria-label="Username"
                autoComplete="username"
                placeholder="Your email address"
              />
            </>
          ) : (
            <input
              className={field}
              required={!(item.id === "n8n" && item.managed)}
              type="url"
              aria-label="Server URL"
              placeholder="https://service.example.org"
              name="url"
            />
          )}
          <input
            className={field}
            type="password"
            autoComplete="new-password"
            name="secret"
            required={mail}
            aria-label="Credential"
            placeholder={mail ? "App password" : "API key, if required"}
          />
          <p className="text-xs text-t3">
            Saved on this server. Use only a server you trust.
          </p>
          {error && (
            <p role="alert" className="text-warn">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button disabled={busy} type="submit" variant="solid" size="md">
              {busy ? "Checking…" : "Test and save"}
            </Button>
            {!item.managed && item.status !== "unknown" && (
              <Button
                disabled={busy}
                size="md"
                onClick={() => {
                  if (
                    !mail ||
                    confirm(
                      "Disconnect mail and clear local drafts and triage?",
                    )
                  )
                    void save({}, "DELETE");
                }}
              >
                Disconnect
              </Button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

export function Setup() {
  const [screen, setScreen] = useState("loading");
  const [items, setItems] = useState<Service[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load(force = false) {
    setBusy(true);
    try {
      const res = await fetch("/api/services");
      if (res.status === 401) {
        setScreen("login");
        return;
      }
      if (!res.ok) throw Error();
      const data = await res.json();
      setItems(data.services);
      if (force || !data.ready || location.hash === "#services")
        setScreen("services");
      else {
        setScreen("app");
        startLiveSync();
      }
    } catch {
      setScreen("retry");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await change("login", Object.fromEntries(new FormData(e.currentTarget)));
      await load();
    } catch {
      setError("Check your access key and try again.");
      setBusy(false);
    }
  }
  if (screen === "app") return <App />;
  return (
    <main className="h-full overflow-y-auto px-5">
      <div
        className={
          "mx-auto py-[max(40px,10vh)] " +
          (screen === "services" ? "max-w-xl" : "max-w-sm")
        }
      >
        <div className="mb-9 flex items-center gap-2.5 font-semibold text-lg">
          <Mark size={22} />
          <Wordmark />
        </div>
        {screen === "loading" && <p role="status">Connecting…</p>}
        {screen === "retry" && (
          <Button onClick={() => load()}>Retry connection</Button>
        )}
        {screen === "login" && (
          <form onSubmit={login} className="grid gap-4">
            <h1 className="text-2xl font-medium">Connect to your server</h1>
            <p className="text-t2">
              Paste the key from the preview terminal, or run{" "}
              <code className="text-t1">python3 logios.py key</code> on your
              server.
            </p>
            <input
              required
              type="password"
              name="key"
              className={field}
              placeholder="Access key"
              aria-label="Access key"
              autoComplete="current-password"
            />
            {error && (
              <p role="alert" className="text-warn">
                {error}
              </p>
            )}
            <Button
              type="submit"
              size="md"
              variant="solid"
              className="h-10"
              disabled={busy}
            >
              {busy ? "Connecting…" : "Continue"}
            </Button>
          </form>
        )}
        {screen === "services" && (
          <>
            <div className="flex items-center justify-between mb-2">
              <h1 className="text-2xl font-medium">Your services</h1>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => load(true)}
              >
                <RefreshCw size={14} className={busy ? "animate-spin" : ""} />
                Refresh
              </Button>
            </div>
            <p className="text-t2 mb-5">
              Connect what you use. You can change these settings anytime.
            </p>
            <Card flush className="divide-y divide-line overflow-hidden">
              {items.map((item) => (
                <Connection
                  key={item.id}
                  item={item}
                  refresh={() => load(true)}
                />
              ))}
            </Card>
            <div className="mt-6 flex justify-between">
              <Button
                size="md"
                variant="ghost"
                onClick={async () => {
                  await change("logout");
                  for (const k of Object.keys(localStorage))
                    if (k.startsWith("hermes.")) localStorage.removeItem(k);
                  location.reload();
                }}
              >
                Sign out
              </Button>
              <Button
                size="md"
                variant="solid"
                onClick={async () => {
                  await change("ready");
                  location.replace("/");
                }}
              >
                Open dashboard <ChevronRight size={14} />
              </Button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
