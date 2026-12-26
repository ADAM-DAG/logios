import { Integration, type IntegrationItem } from "./Integration";
import { clearBrowserPush } from "./WebNotifications";
import type { AI } from "./Models";
import { useState, useEffect, useRef, type FormEvent } from "react";
import {
  icons,
  dashboardBeta,
  linuxBeta,
  macApp,
  selectedSection,
} from "@/lib/services";
import { ChevronRight, RefreshCw, LogOut, Search, X } from "lucide-react";
import { Button, Card, Mark, Wordmark } from "@/ui";
import { startLiveSync } from "@/lib/store";
import { Preferences, type Options } from "./Preferences";
import { SetupTour, type TourStart } from "./SetupTour";
import { currentPlan, type Plan } from "./agentPlan";
import { SetupGuide } from "./SetupGuide";
import { App } from "./App";

type Service = IntegrationItem & {
  mailboxes?: {
    id: string;
    label: string;
    user: string;
    online: boolean;
    sending: boolean;
  }[];
  managed: boolean;
  needsKey?: boolean;
};
const keywords: Record<string, string> = {
  custom: "plugin template integration link health json addon",
  enkrio: "tasks projects productivity mcp checklist",
  restic: "backup snapshots",
  kuma: "uptime monitors",
  proxmox: "virtual machines containers",
  gitea: "git repositories pull requests",
  github: "pull requests repo",
  vikunja: "tasks deadlines",
  homeassistant: "smart home sensors devices",
  compatible: "LM Studio llama.cpp",
  mail: "imap smtp inbox",
  speech: "voice audio",
  ollama: "local models",
  n8n: "workflow automation",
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

function Connection({
  item,
  refresh,
  n8nPort,
}: {
  item: Service;
  refresh: () => void;
  n8nPort?: number;
}) {
  const [open, setOpen] = useState(() => selectedSection() === item.id);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const Icon = icons[item.id];
  const mail = item.id === "mail";
  const localWorkflows = item.id === "n8n" && item.managed;
  const reachableOnly =
    item.needsKey ||
    ["hermes", "ollama", "compatible", "speech"].includes(item.id);

  async function save(
    values: object,
    method: string,
    path = "services/" + item.id,
  ) {
    setBusy(true);
    setError("");
    try {
      await change(path, values, method);
      setOpen(item.id === "mail");
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div id={"setting-" + item.id}>
      <button
        className="flex items-center px-4 py-4 gap-3 w-full text-left hover:bg-card-hover"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon size={19} className="text-t2 shrink-0" strokeWidth={1.6} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium [overflow-wrap:anywhere]">
            {item.name}
          </span>
          <span className="block text-xs text-t2 truncate" title={item.detail}>
            {item.detail}
          </span>
        </span>
        <span className="flex items-center gap-2 text-xs text-t2">
          {item.status !== "unknown" && (
            <span
              className={
                "size-1.5 rounded-full " +
                (item.status === "up" && !item.partial
                  ? reachableOnly
                    ? "bg-t2"
                    : "bg-ok"
                  : "bg-warn")
              }
            />
          )}
          {item.status === "up"
            ? item.partial
              ? "Partial"
              : reachableOnly
                ? "Reachable"
                : "Connected"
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
            const form = e.currentTarget;
            void save(Object.fromEntries(new FormData(form)), "PUT").then(
              () => {
                const password = form.querySelectorAll<HTMLInputElement>(
                  "input[type=password]",
                );
                password.forEach((p) => (p.value = ""));
              },
            );
          }}
        >
          {item.managed && (
            <p className="text-t2 text-sm">
              Managed by Docker Compose.{" "}
              {item.id === "n8n"
                ? "In the n8n editor, open Settings → n8n API and create a key. Leave Server URL blank and paste the key below to show active workflow counts."
                : "Enter another server to override this connection."}
            </p>
          )}
          {item.id === "n8n" &&
            item.managed &&
            n8nPort &&
            ["127.0.0.1", "localhost"].includes(location.hostname) && (
              <a
                target="_blank"
                rel="noreferrer"
                className="text-sm underline"
                href={"http://localhost:" + n8nPort}
              >
                Open n8n and create your owner account ↗
              </a>
            )}
          {item.id === "speech" && item.managed && (
            <p className="text-t2 text-sm">
              To test dictation, open Ask and record a short message. The first
              transcription downloads the speech model.
            </p>
          )}
          {item.id === "hermes" && (
            <p className="text-t2 text-sm">
              For a separate gateway, enter your Hermes URL and API server key.
              Keep your provider or subscription login in Hermes. Choose its
              default or a named route in AI defaults.
            </p>
          )}
          {item.id === "compatible" && (
            <p className="text-t2 text-sm">
              Enter the API base URL including /v1. The server must support
              model listing and chat completions. Hosted requests may cost
              money.
            </p>
          )}
          {["hermes", "ollama", "compatible"].includes(item.id) && (
            <p className="text-t2 text-sm">
              Use HTTPS for remote servers. From Docker, use
              host.docker.internal for services on this machine. Changing a
              connection clears its saved defaults.
            </p>
          )}
          {mail ? (
            <>
              {item.mailboxes?.map((box) => (
                <div
                  key={box.id}
                  className="flex items-center justify-between gap-2 border-b border-line pb-3"
                >
                  <div className="min-w-0">
                    <div className="truncate">{box.label}</div>
                    <div className="truncate text-xs text-t2">
                      {box.online ? "Online" : "Offline"} ·{" "}
                      {box.sending ? "SMTP configured" : "Read only"} ·{" "}
                      {box.user}
                    </div>
                  </div>
                  <Button
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          "Disconnect " +
                            box.user +
                            "? Saved drafts stay on the server.",
                        )
                      )
                        void save({}, "DELETE", "mailboxes/" + box.id);
                    }}
                  >
                    Disconnect
                  </Button>
                </div>
              ))}
              <h3 className="font-medium">Add or update an inbox</h3>
              <p className="text-sm text-t2">
                Read the latest 25 messages per inbox. Logios leaves your mail
                flags unchanged.
              </p>
              <input
                className={field}
                name="label"
                aria-label="Mailbox label"
                placeholder="Label, e.g. Work"
              />
              <input
                required
                className={field}
                name="host"
                aria-label="IMAP host"
                placeholder="IMAP host · port 993"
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
              defaultValue={item.target?.url}
              required={!localWorkflows}
              type="url"
              aria-label="Server URL"
              placeholder={
                item.id === "compatible"
                  ? "http://host.docker.internal:1234/v1"
                  : localWorkflows
                    ? "Bundled n8n server"
                    : "https://service.example.org"
              }
              name="url"
            />
          )}
          <input
            className={field}
            type="password"
            autoComplete="new-password"
            name="secret"
            required={mail || localWorkflows}
            aria-label="Credential"
            placeholder={
              mail
                ? "App password"
                : localWorkflows
                  ? "n8n API key"
                  : "API key, if required"
            }
          />
          {mail && (
            <details>
              <summary className="cursor-pointer text-sm text-t2">
                Outgoing mail · optional
              </summary>
              <div className="mt-3 grid gap-2">
                <input
                  name="smtpHost"
                  className={field}
                  placeholder="SMTP host · port 465"
                  aria-label="SMTP host"
                />
                <input
                  type="password"
                  autoComplete="new-password"
                  name="smtpSecret"
                  className={field}
                  placeholder="Same password as IMAP by default"
                  aria-label="SMTP password"
                />
                <p className="text-sm text-t2">
                  Enter your email as the IMAP username. Only a trusted iPhone
                  can send replies. Saving tests the connection without sending
                  a message.
                </p>
              </div>
            </details>
          )}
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
            {!mail && !item.managed && item.status !== "unknown" && (
              <Button
                disabled={busy}
                size="md"
                onClick={() => {
                  if (confirm("Disconnect " + item.name + "?"))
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
  const [agentPlan, setAgentPlan] = useState<Plan>();
  const [resume, setResume] = useState(false);
  const [tour, setTour] = useState<TourStart | null>(null);
  const [first, setFirst] = useState(false);
  const [ai, setAi] = useState<AI>();
  const [prefs, setPrefs] = useState<Options>();
  const [items, setItems] = useState<Service[]>([]);
  const [filter, setFilter] = useState("");
  const [category, setCategory] = useState("All");
  const [adding, setAdding] = useState(0);
  const shortcuts = items.filter((i) => i.shortcut).length;
  const query = filter.trim().toLowerCase();
  const group = (s: Service) =>
    s.form?.category ??
    (["mail", "n8n"].includes(s.id) ? "Productivity" : "AI & voice");
  const priority = (s: Service) =>
    s.id === "enkrio" ? 0 : s.installed ? 1 : s.id === "custom" ? 3 : 2;

  const matches = items
    .filter(
      (s) =>
        category === "All" ||
        (category === "Installed"
          ? !!s.installed
          : category === "Reachable"
            ? s.status === "up" && !s.shortcut
            : group(s) === category),
    )
    .filter((item) =>
      [item.name, item.detail, item.form?.detail, keywords[item.id]]
        .join(" ")
        .toLowerCase()
        .includes(query),
    )
    .sort(
      (a, b) =>
        Number(a.status === "unknown") - Number(b.status === "unknown") ||
        priority(a) - priority(b),
    );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  async function load(force = false, fresh = false) {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    const settings =
      force || location.hash === "#services" || selectedSection();
    setBusy(true);
    try {
      const res = await fetch(
        fresh
          ? "/api/services?fresh=1"
          : settings
            ? "/api/services"
            : "/api/services?startup=1",
        { signal: request.signal },
      );
      if (res.status === 401) {
        setScreen("login");
        return;
      }
      if (!res.ok) throw Error();
      const data = await res.json();
      if (!settings && (data.ready || (dashboardBeta && !macApp))) {
        setScreen("app");
        startLiveSync();
        return;
      }
      setTour(macApp && !settings && !data.ready ? "machines" : null);
      setFirst(!data.ready);
      setItems(data.services);
      setAi(data.ai);
      setPrefs(data.preferences);
      setScreen("services");
    } catch {
      if (!request.signal.aborted) setScreen("retry");
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    function handleHash() {
      const ticket = location.hash.match(/^#ticket=([a-f0-9]{64})(&setup)?$/);
      if (ticket) {
        history.replaceState(null, "", "/");
        void change("login", { ticket: ticket[1] })
          .then(() => load(!!ticket[2]))
          .catch(() => setScreen("login"));
        return;
      }
      // Re-evaluate the current route on Back and Forward, including a hashless Home.
      void load();
    }
    handleHash();
    window.addEventListener("hashchange", handleHash);
    window.addEventListener("logios:settings", handleHash);
    return () => {
      pending.current?.abort();
      window.removeEventListener("hashchange", handleHash);
      window.removeEventListener("logios:settings", handleHash);
    };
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
  useEffect(() => {
    const section = selectedSection();
    if (screen === "services" && section) {
      document
        .getElementById("setting-" + section)
        ?.scrollIntoView({ block: "start" });
    }
  }, [screen]);
  function showSetting(id: string) {
    setFilter("");
    setCategory("All");
    setAdding(0);
    // Expand inline so switching steps keeps edits in other forms intact.
    requestAnimationFrame(() => {
      const row = document.getElementById("setting-" + id);
      if (!row) return;
      const control = row.querySelector<HTMLElement>(
        ":scope > button, :scope > summary",
      );
      if (row instanceof HTMLDetailsElement) row.open = true;
      else if (control?.getAttribute("aria-expanded") === "false")
        control.click();
      control?.focus({ preventScroll: true });
      row.scrollIntoView({ block: "start" });
    });
  }
  async function leave(signOut = false) {
    setBusy(true);
    setError("");
    try {
      await change(signOut ? "logout" : "ready");
      if (signOut) {
        await clearBrowserPush().catch(() => {});
        for (const k of Object.keys(localStorage))
          if (k.startsWith("hermes.")) localStorage.removeItem(k);
        location.replace("/");
        return;
      }
      history.replaceState(null, "", "/");
      setTour(null);
      setFirst(false);
      setScreen("app");
      startLiveSync();
      setBusy(false);
    } catch {
      setError("Could not reach Logios. Check your connection and try again.");
      setBusy(false);
    }
  }
  if (screen === "app") return <App />;
  const touring = screen === "services" && tour;
  const settingsPage = (
    <main hidden={!!touring} className="h-full overflow-y-auto px-5">
      <div
        className={
          "mx-auto " +
          (screen === "services"
            ? "max-w-[1040px] py-8 max-sm:py-5"
            : "max-w-sm py-[max(40px,10vh)]")
        }
      >
        <div className="mb-8 flex items-center gap-2.5 font-semibold text-lg">
          <Mark size={22} />
          <Wordmark />
          {screen === "services" && (
            <>
              <span className="font-mono text-xs font-normal text-t2 max-[360px]:hidden">
                / settings
              </span>
              <Button
                className="ml-auto"
                size="md"
                variant="ghost"
                disabled={busy}
                onClick={() => void leave(true)}
              >
                <LogOut size={14} />
                Sign out
              </Button>
            </>
          )}
        </div>
        {screen === "loading" && <p role="status">Connecting…</p>}
        {screen === "retry" && (
          <Button onClick={() => load()}>Retry connection</Button>
        )}
        {screen === "login" && (
          <form onSubmit={login} className="grid gap-4">
            <h1 className="text-2xl font-medium">Connect to your server</h1>
            <p className="text-t2">
              {macApp ? (
                <>Choose Sign In to Dashboard from the Logios menu bar icon.</>
              ) : linuxBeta ? (
                <>
                  Run <code>sh start.sh</code> again to get a private sign-in
                  link.
                </>
              ) : dashboardBeta ? (
                <>Double-click Start Logios.command to sign in again.</>
              ) : (
                <>
                  Reopen the installer for automatic sign-in or run{" "}
                  <code className="text-t1">python3 logios.py key</code> on your
                  server.
                </>
              )}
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
            {ai && (
              <SetupGuide
                items={items}
                ai={ai}
                first={first}
                resume={resume}
                open={showSetting}
                startTour={(start) => {
                  setError("");
                  setResume(false);
                  setTour(start);
                }}
              />
            )}
            <div className="grid gap-7 md:grid-cols-2 items-start">
              <section className="min-w-0">
                <div className="flex items-center justify-between mb-4">
                  <h1 className="text-xl font-medium tracking-tight">
                    Your services
                  </h1>
                  <Button
                    variant="ghost"
                    className="ml-auto"
                    onClick={() => {
                      setFilter("");
                      setCategory("Custom");
                      setAdding(adding + 1);
                    }}
                  >
                    + Custom
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => load(true, true)}
                  >
                    <RefreshCw
                      size={14}
                      className={busy ? "animate-spin" : ""}
                    />{" "}
                    <span className="max-[360px]:sr-only">Refresh</span>
                  </Button>
                </div>
                <div className="flex items-center gap-2 rounded-md border border-line bg-raise px-3 mb-3 focus-within:border-line-2">
                  <Search size={16} className="text-t2" />
                  <input
                    aria-label="Search services"
                    className="bg-transparent min-w-0 flex-1 py-2.5 text-base placeholder:text-t3 outline-none"
                    placeholder="Search services"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setFilter("");
                    }}
                  />
                  {filter && (
                    <button
                      aria-label="Clear search"
                      onClick={() => setFilter("")}
                      className="p-1 text-t2 hover:text-t1"
                    >
                      <X size={15} />
                    </button>
                  )}
                  <select
                    aria-label="Service category"
                    className="border-l border-line pl-2 max-w-[42%] bg-raise text-t2 text-sm"
                    value={category}
                    onChange={(e) => {
                      setCategory(e.target.value);
                      setAdding(0);
                    }}
                  >
                    {[
                      "All",
                      "Reachable",
                      ...(items.some((s) => s.installed) ? ["Installed"] : []),
                      "Productivity",
                      "Code",
                      "Infrastructure",
                      "AI & voice",
                      "Custom",
                    ].map((c) => (
                      <option key={c} value={c}>
                        {c === "All" ? "All services" : c}
                      </option>
                    ))}
                  </select>
                </div>
                <Card flush className="divide-y divide-line overflow-hidden">
                  {matches.length === 0 && (
                    <p role="status" className="px-4 py-5 text-t2">
                      No matching services
                    </p>
                  )}
                  {matches.map((item) =>
                    item.form ? (
                      <Integration
                        key={item.id}
                        item={item}
                        items={items}
                        preview={!!prefs?.dashboardOnly}
                        adding={adding}
                        save={change}
                        refresh={(reset) => {
                          setAdding(0);
                          if (reset) {
                            setCategory("All");
                            setFilter("");
                          }
                          void load(true);
                        }}
                      />
                    ) : (
                      <Connection
                        key={item.id}
                        item={item}
                        n8nPort={prefs?.n8nPort}
                        refresh={() => load(true)}
                      />
                    ),
                  )}
                </Card>
                <p className="my-4 text-sm text-t2">
                  {
                    items.filter(
                      (i) => i.status === "up" && !i.shortcut && !i.partial,
                    ).length
                  }{" "}
                  reachable ·{" "}
                  {shortcuts > 0 &&
                    shortcuts +
                      (shortcuts === 1 ? " shortcut · " : " shortcuts · ")}
                  {items.some((i) => i.partial) &&
                    items.filter((i) => i.partial).length + " partial · "}
                  {items.filter((i) => i.status === "down").length} offline ·{" "}
                  {items.filter((i) => i.status === "unknown").length} available
                  to connect
                </p>
                {items.some((x) => x.id === "n8n" && x.managed) &&
                  prefs?.n8nPort &&
                  ["127.0.0.1", "localhost"].includes(location.hostname) && (
                    <p className="mb-4 text-sm text-t2">
                      First time using automations?{" "}
                      <a
                        target="_blank"
                        rel="noreferrer"
                        className="underline text-t1"
                        href={"http://localhost:" + prefs.n8nPort}
                      >
                        Create your n8n owner account ↗
                      </a>
                    </p>
                  )}
              </section>
              <section className="min-w-0">
                {prefs && ai && (
                  <Preferences
                    ai={ai}
                    openService={showSetting}
                    options={prefs}
                    change={change}
                    refresh={() => load(true)}
                  />
                )}
              </section>
            </div>
            <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 mt-6 bg-bg border-t border-line pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <span className="text-sm text-t2 max-sm:hidden">
                Connections are optional. Change them anytime in Settings.
              </span>
              {error && (
                <p role="alert" className="text-warn">
                  {error}
                </p>
              )}
              <Button
                className="h-10 ml-auto max-sm:w-full"
                size="md"
                variant="solid"
                disabled={busy}
                onClick={() => void leave()}
              >
                Open dashboard <ChevronRight size={14} />
              </Button>
            </footer>
          </>
        )}
      </div>
    </main>
  );
  return (
    <>
      {touring && (
        <SetupTour
          start={touring}
          items={items}
          plan={agentPlan ?? currentPlan(ai)}
          change={setAgentPlan}
          open={(id, fromReview) => {
            setResume(!!fromReview);
            setTour(null);
            setError("");
            if (id) showSetting(id);
          }}
          finish={() => void leave()}
          busy={busy}
          error={error}
        />
      )}
      {settingsPage}
    </>
  );
}
