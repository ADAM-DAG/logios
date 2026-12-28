import type { Mailbox } from "./MailboxSettings";
import type { IntegrationItem } from "./Integration";
import { clearBrowserPush } from "./WebNotifications";
import type { AI } from "./Models";
import {
  lazy,
  Suspense,
  Fragment,
  useState,
  useEffect,
  useRef,
  type FormEvent,
} from "react";
import {
  dashboardBeta,
  linuxBeta,
  macApp,
  macSettings,
  revealSettings,
  settings,
  selectedSection,
  setupWithAI,
  type AssistantRequest,
} from "@/lib/services";
import { ChevronRight, RefreshCw, LogOut, Search, X } from "lucide-react";
import { Button, Card, Mark, Wordmark } from "@/ui";
import { startLiveSync } from "@/lib/store";
import type { Options } from "./Preferences";
import type { TourStart } from "./SetupTour";
import { ServiceButton, configured } from "./ServiceButton";

import { machineBridge, Manager } from "./Machines";
import {
  currentPlan,
  tools,
  canInstall,
  validHost,
  type Plan,
  setupGoal,
  emptyPlan,
} from "./agentPlan";
import { App } from "./App";

// Defer account setup, provider editors and onboarding on regular dashboard visits.
const SetupTour = lazy(async () => ({ default: (await import("./SetupTour")).SetupTour }));
const SetupStart = lazy(async () => ({ default: (await import("./SetupStart")).SetupStart }));
const SetupGuide = lazy(async () => ({ default: (await import("./SetupGuide")).SetupGuide }));
const SetupAssistant = lazy(async () => ({ default: (await import("./SetupAssistant")).SetupAssistant }));
const MailboxSettings = lazy(async () => ({ default: (await import("./MailboxSettings")).MailboxSettings }));
const Preferences = lazy(async () => ({ default: (await import("./Preferences")).Preferences }));
const Integration = lazy(async () => ({ default: (await import("./Integration")).Integration }));
const ProviderForm = lazy(async () => ({ default: (await import("./ProviderForm")).ProviderForm }));
const AgentSetup = lazy(async () => ({
  default: (await import("./AgentSetup")).AgentSetup,
}));

type Service = IntegrationItem & {
  mailboxes?: Mailbox[];
  managed: boolean;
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
  mail: "imap smtp inbox gmail hostinger icloud fastmail",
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
  inline,
  install,
  mailAssist,
  existing,
  preferServer,
  host,
}: {
  item: Service;
  refresh: () => Promise<void>;
  n8nPort?: number;
  inline?: boolean;
  existing?: boolean;
  preferServer?: boolean;
  host?: string;
  install?: () => void;
  mailAssist?: () => void;
}) {
  const [open, setOpen] = useState(() => selectedSection() === item.id);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const mail = item.id === "mail";
  async function save(
    values: object,
    method: string,
    path = "services/" + item.id,
  ) {
    setBusy(true);
    setError("");
    try {
      await change(path, values, method);
      setOpen(false);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const form = (
    <ProviderForm
      item={item}
      inline={inline}
      refresh={refresh}
      existing={existing}
      preferServer={preferServer}
      host={host}
      install={install}
      save={save}
      busy={busy}
      error={error}
    />
  );
  if (inline) return <Card className="min-w-0">{form}</Card>;
  return (
    <div id={"setting-" + item.id}>
      <ServiceButton item={item} open={open} toggle={() => setOpen(!open)} />
      {open && mail && (
        <MailboxSettings
          assist={mailAssist}
          boxes={item.mailboxes ?? []}
          change={change}
          refresh={refresh}
        />
      )}
      {open && !mail && (
        <>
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
          {form}
        </>
      )}
    </div>
  );
}

export function Setup() {
  const [screen, setScreen] = useState("loading");
  const [agentPlan, setAgentPlan] = useState<Plan>();
  // Enter through the welcome animation only on first run or an explicit replay.
  // All Back actions return to the same choices immediately.
  const [route, setTour] = useState<TourStart | "welcome" | "suggest" | null>(
    null,
  );
  const tour = route === "welcome" ? "start" : route;
  const [previous, setPrevious] = useState<TourStart | null>(null);
  const [intent, setIntent] = useState<AssistantRequest>();
  const fromDashboard = useRef(false);
  const [assistant, setAssistant] = useState("");
  const [provider, setProvider] = useState("");
  const [preferred, setPreferred] = useState("");
  const [managed, manage] = useState("");
  const [hosts, setHosts] = useState<string[]>([]);
  useEffect(() => {
    if (!macApp || screen !== "services" || (tour && tour !== "start")) return;
    let active = true;
    function refresh() {
      machineBridge()
        ?.postMessage({ action: "listStacks", value: "" })
        .then((reply) => {
          if (!active) return;
          setPreferred(
            reply.startup && validHost(reply.startup) ? reply.startup : "",
          );
          setHosts(reply.hosts?.filter(validHost) ?? []);
        })
        .catch(() => {});
    }
    refresh();
    window.addEventListener("logios:machines", refresh);
    return () => {
      active = false;
      window.removeEventListener("logios:machines", refresh);
    };
  }, [screen, tour]);
  function suggest(id = "") {
    setIntent(undefined);
    setPrevious(tour === "suggest" ? null : tour);
    setProvider(id);
    setTour("suggest");
  }
  async function saveDefaults(id: string, chat: boolean, mail: boolean) {
    await change("models/setup", { id, chat, mail }, "PUT");
    await load(true);
  }
  const [first, setFirst] = useState(false);
  const [ai, setAi] = useState<AI>();
  const [prefs, setPrefs] = useState<Options>();
  const [items, setItems] = useState<Service[]>([]);
  const [section, setSection] = useState(selectedSection);
  const groupName =
    section === "models" || section === "access"
      ? section
      : [
            "preferences",
            "migration",
            "schedule",
            "widgets",
            "phone",
            "notifications",
            "alerts",
            "reports",
            "about",
          ].includes(section ?? "")
        ? "preferences"
        : "services";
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
        Number(configured(b)) - Number(configured(a)) ||
        priority(a) - priority(b),
    );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const wasEditing = useRef(false);
  const initialLaunch = useRef(true);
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
      const launching = initialLaunch.current;
      initialLaunch.current = false;
      if (macApp && launching && !settings) {
        const saved = await machineBridge()
          ?.postMessage({ action: "listStacks", value: "" })
          .catch(() => undefined);
        if (request.signal.aborted) return;
        if (saved?.startup && validHost(saved.startup)) {
          manage(saved.startup);
          setScreen("manager");
          return;
        }
      }
      if (!settings && (data.ready || (dashboardBeta && !macApp))) {
        setScreen("app");
        startLiveSync();
        return;
      }
      if (!force) {
        setSection(selectedSection());
        setTour(macApp && !settings && !data.ready ? "welcome" : null);
      }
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
      const ticket = location.hash.match(
        /^#ticket=([a-f0-9]{64})(&setup|&models|&speech)?$/,
      );
      if (ticket) {
        history.replaceState(
          null,
          "",
          ticket[2] === "&models" || ticket[2] === "&speech"
            ? "/#services/" + ticket[2].slice(1)
            : "/",
        );
        void change("login", { ticket: ticket[1] })
          .then(() => load(!!ticket[2]))
          .catch(() => setScreen("login"));
        return;
      }
      if (macSettings && (location.hash === "#services" || selectedSection())) {
        if (wasEditing.current) {
          // Keep the loaded forms, edits and service checks when switching panes.
          const next = selectedSection();
          setSection(next);
          if (next === "speech") showSetting(next);
          return;
        }
        setScreen("loading");
      }
      // Re-evaluate the current route on Back and Forward, including a hashless Home.
      void load();
    }
    function openSetup() {
      if (!macApp || document.querySelector('[role="dialog"]')) return;
      setTour("welcome");
      setError("");
      void load(true);
    }
    function manageServer(event: Event) {
      const host = (event as CustomEvent<string>).detail;
      if (!macApp || !host || !validHost(host)) return;
      pending.current?.abort();
      setBusy(false);
      manage(host);
      setTour(null);
      setScreen("manager");
    }
    function assist(event: Event) {
      setIntent((event as CustomEvent<AssistantRequest>).detail);
      fromDashboard.current = !wasEditing.current;
      if (fromDashboard.current) setScreen("loading");
      setPrevious(null);
      setTour("suggest");
      setError("");
      void load(true);
    }
    handleHash();
    window.addEventListener("logios:managed", manageServer);
    window.addEventListener("logios:assist", assist);
    window.addEventListener("logios:setup", openSetup);
    window.addEventListener("hashchange", handleHash);
    window.addEventListener("logios:settings", handleHash);
    return () => {
      pending.current?.abort();
      window.removeEventListener("logios:managed", manageServer);
      window.removeEventListener("logios:assist", assist);
      window.removeEventListener("logios:setup", openSetup);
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
  const inSettings = screen === "services" && !tour;
  useEffect(() => {
    if (wasEditing.current && !inSettings) revealSettings("closed");
    wasEditing.current = inSettings;
  }, [inSettings]);
  useEffect(() => {
    if (macSettings && inSettings) revealSettings(groupName);
  }, [inSettings, groupName]);

  useEffect(() => {
    if (!macSettings) return;
    function done() {
      pending.current?.abort();
      // Done can arrive before the first settings response. Only complete
      // onboarding if the setup choices were actually displayed.
      if (inSettings && first) {
        void leave();
        return;
      }
      history.replaceState(null, "", "/");
      if (!inSettings) {
        void load();
        return;
      }
      setScreen("app");
      setBusy(false);
      startLiveSync();
    }
    window.addEventListener("logios:done", done);
    return () => window.removeEventListener("logios:done", done);
  }, [inSettings, first]);

  useEffect(() => {
    if (inSettings && macSettings) {
      document.querySelector("main[data-settings]")?.scrollTo(0, 0);
      if (section && section !== groupName) {
        if (section === "writing") revealSettings("dictation");
        else showSetting(section);
      }
    } else if (inSettings && section) {
      document
        .getElementById("setting-" + section)
        ?.scrollIntoView({ block: "start" });
    }
  }, [inSettings, section]);
  function showSetting(id: string) {
    if (macSettings && id !== selectedSection()) {
      settings(id);
      return;
    }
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
        for (const type of ["sessionStorage", "localStorage"] as const) {
          try {
            const storage = window[type];
            for (const k of Object.keys(storage))
              if (k.startsWith("hermes.")) storage.removeItem(k);
          } catch { /* Storage may be disabled. The login has already been revoked. */ }
        }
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
  function backFromSetup() {
    setTour(previous);
    if (intent && fromDashboard.current) {
      pending.current?.abort();
      setBusy(false);
      setScreen("app");
      startLiveSync();
    }
  }
  if (screen === "app") return <App />;
  if (screen === "manager")
    return (
      <Manager
        host={managed}
        settings={() => {
          setTour(null);
          if (macSettings) settings();
          else void load(true);
        }}
        dashboard={() => void leave()}
        error={error}
        busy={busy}
        setup={() => {
          setAgentPlan({
            ...emptyPlan,
            host: managed,
            server: true,
            defaultServer: true,
          });
          setAssistant("");
          setTour("start");
          void load(true);
        }}
      />
    );
  if (intent && tour === "suggest" && screen === "loading") {
    return (
      <div className="grid h-full place-content-center justify-items-center gap-3 text-t2">
        <p role="status">Checking your connections…</p>
        <Button onClick={backFromSetup}>Back</Button>
      </div>
    );
  }
  if ((macApp || macSettings) && screen === "loading") {
    return (
      <div
        role="status"
        className="grid h-full place-items-center text-t2 setup-connecting"
      >
        Connecting…
      </div>
    );
  }
  const setup =
    screen === "services" && (macApp || tour === "suggest") ? tour : null;
  const available =
    ai?.models.filter((m) => !ai.needsStarter || m.id !== "hermes") ?? [];
  const initialModel =
    available.find((m) => m.id === intent?.model) ??
    available.find((m) => m.id === ai?.routes.chat) ??
    (available.length === 1 ? available[0] : undefined);
  const suggesting = setup === "suggest";
  const touring = !suggesting && setup !== "start" && setup;
  const plan = agentPlan ?? {
    ...currentPlan(ai),
    ...(preferred
      ? { host: preferred, server: true, defaultServer: true }
      : {}),
  };
  const model = ai?.models.find(
    (m) => m.id === assistant && !(m.id === "hermes" && ai.needsStarter),
  );
  function installer(item: Service) {
    if (!macApp || configured(item) || !canInstall(item.id)) return;
    return () => {
      setAgentPlan({
        ...plan,
        choices: {
          ...plan.choices,
          [item.id]:
            plan.choices[item.id] === "ssh" ||
            (!plan.choices[item.id] && plan.defaultServer)
              ? "ssh"
              : "mac",
        },
      });
      setTour("configure");
    };
  }
  function showSettings(id?: string) {
    setTour(null);
    setError("");
    if (id) showSetting(id);
  }
  function editor(
    id: string,
    navigate: (id: string) => void,
    saved: () => void,
    draft = plan,
  ) {
    const refresh = () => load(true);
    if (
      prefs &&
      ai &&
      ["models", "email", "writing", "notifications", "chatgpt", "schedule", "widgets"].includes(id)
    ) {
      return (
        <Preferences
          focus={id === "email" || id === "chatgpt" ? "models" : id}
          task={
            id === "email"
              ? "mail"
              : id === "models" || id === "chatgpt"
                ? "chat"
                : undefined
          }
          provider={id === "chatgpt" ? "chatgpt" : draft.choices[id]}
          ai={ai}
          options={prefs}
          initialTime={id === "schedule" && !prefs.schedule.times.length ? "08:00" : undefined}
          openService={(target) =>
            navigate(target === "models" ? "chatgpt" : target)
          }
          change={change}
          refresh={refresh}
        />
      );
    }
    const item = items.find((s) => s.id === id);
    if (!item)
      return (
        <p role="alert">
          This service is unavailable. Try refreshing in Settings.
        </p>
      );
    if (id === "mail")
      return (
        <MailboxSettings
          boxes={item.mailboxes ?? []}
          change={change}
          replies={draft.choices.mail === "send"}
          preset={draft.inboxPreset}
          initialUser={draft.inboxUser}
          initialUsers={draft.inboxUsers}
          refresh={async () => {
            await refresh();
            saved();
          }}
        />
      );
    const method = draft.choices[id] ?? "setup";
    if (item.form)
      return (
        <Integration
          item={
            id === "github" && draft.githubRepo && !configured(item)
              ? { ...item, target: { repo: draft.githubRepo } }
              : item
          }
          items={items}
          inline={method}
          adding={0}
          preview={!!prefs?.dashboardOnly}
          save={change}
          refresh={() => {
            saved();
            void refresh();
          }}
        />
      );
    return (
      <Connection
        item={item}
        inline
        existing={method === "existing"}
        preferServer={
          method === "ssh" || (method === "setup" && draft.defaultServer)
        }
        host={draft.host}
        refresh={() => {
          saved();
          return refresh();
        }}
      />
    );
  }
  const settingsPage = (
    <main
      data-settings=""
      hidden={!!setup}
      className="h-full overflow-y-auto px-5"
    >
      <div
        className={
          "mx-auto " +
          (screen === "services"
            ? macSettings
              ? "max-w-[716px] py-5"
              : "max-w-[1120px] py-6 max-sm:py-5"
            : "max-w-sm py-[max(40px,10vh)]")
        }
      >
        {(!macSettings || screen !== "services") && (
          <div className="mb-5 flex items-center gap-2.5 font-semibold text-lg">
            <Mark size={22} />
            <Wordmark />
            {screen === "services" && (
              <>
                <span className="font-mono text-xs font-normal text-t2 max-[360px]:hidden">
                  / settings
                </span>
                <Button
                  size="md"
                  className="ml-auto h-9"
                  variant="solid"
                  disabled={busy}
                  onClick={() => void leave()}
                >
                  Open dashboard <ChevronRight size={14} />
                </Button>
              </>
            )}
          </div>
        )}
        {screen === "loading" && <p role="status">Connecting…</p>}
        {screen === "retry" && (
          <Button onClick={() => load(tour === "suggest")}>Retry connection</Button>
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
            <div hidden={macSettings && groupName !== "services"}>
              {ai && (
                <SetupGuide
                  items={items}
                  assist={() => setupWithAI()}
                  ai={ai}
                  first={first}
                  resume={
                    !!agentPlan && Object.keys(agentPlan.choices).length > 0
                  }
                  open={showSetting}
                  startTour={(start) => {
                    setError("");
                    setTour(start === "start" ? "welcome" : start);
                  }}
                />
              )}
            </div>
            <div
              className={
                macSettings
                  ? ""
                  : "grid gap-7 lg:gap-10 md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-start"
              }
            >
              <section
                hidden={macSettings && groupName !== "services"}
                className="min-w-0"
              >
                <div className="flex items-center justify-between mb-4">
                  <h1 className="text-xl font-medium tracking-tight">
                    {macSettings ? "Services" : "Your services"}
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
                <div className="grid grid-flow-row-dense gap-2 min-[560px]:grid-cols-2 [&>div]:min-w-0 [&>div]:bg-card [&>div]:rounded-xl [&>div]:border [&>div]:border-line [&>div:has(>button[aria-expanded=true])]:col-span-full [&>div:has(>button[aria-expanded=true])]:border-line-2 [&>div]:scroll-mt-4 [&>div:has(>button[data-active=true])]:col-span-full">
                  {matches.length === 0 && (
                    <p role="status" className="px-4 py-5 text-t2">
                      No matching services
                    </p>
                  )}
                  {matches.map((item, index) => (
                    <Fragment key={item.id}>
                      {index > 0 &&
                        !configured(item) &&
                        configured(matches[index - 1]) && (
                          <h2 className="col-span-full text-t2 text-sm my-1">
                            Available to add
                          </h2>
                        )}
                      {item.form ? (
                        <Integration
                          key={item.id}
                          item={item}
                          install={installer(item)}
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
                          mailAssist={
                            available.length
                              ? () =>
                                  setupWithAI({
                                    goal: "Connect my inbox and help me summarize email and draft replies.",
                                  })
                              : undefined
                          }
                          preferServer={
                            plan.choices[item.id] === "ssh" ||
                            (!plan.choices[item.id] && plan.defaultServer)
                          }
                          host={plan.server ? plan.host : ""}
                          existing={plan.choices[item.id] === "existing"}
                          key={item.id}
                          item={item}
                          install={installer(item)}
                          n8nPort={prefs?.n8nPort}
                          refresh={() => load(true)}
                        />
                      )}
                    </Fragment>
                  ))}
                </div>
                {!macSettings && items.some(configured) && (
                  <p className="my-4 text-xs text-t2">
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
                    {items.filter((i) => i.status === "unknown").length}{" "}
                    available to connect
                  </p>
                )}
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
                {prefs && ai && (!macSettings || groupName !== "services") && (
                  <Preferences
                    focus={macSettings ? groupName : undefined}
                    ai={ai}
                    openService={showSetting}
                    options={prefs}
                    change={change}
                    refresh={() => load(true)}
                  />
                )}
              </section>
            </div>
            {(!macSettings || groupName === "preferences" || error) && (
              <footer className="flex items-center gap-3 mt-6 border-t border-line pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                {error && (
                  <p role="alert" className="text-warn">
                    {error}
                  </p>
                )}
                <Button
                  className="ml-auto"
                  variant="ghost"
                  size="md"
                  disabled={busy}
                  onClick={() => void leave(true)}
                >
                  <LogOut size={14} />
                  Sign out
                </Button>
              </footer>
            )}
          </>
        )}
      </div>
    </main>
  );
  return (
    <Suspense fallback={<p role="status" className="p-6 text-t2">Loading settings…</p>}>
      {setup === "start" && ai && (
        <SetupStart
          intro={route === "welcome"}
          plan={plan}
          hosts={hosts}
          change={setAgentPlan}
          ai={ai}
          assist={suggest}
          manual={() => {
            setAssistant("");
            setTour("tools");
          }}
          settings={() => showSettings()}
          tutorial={() => {
            setPrevious("start");
            setTour("note");
          }}
          busy={busy}
          error={error}
          finish={() => void leave()}
        />
      )}
      {suggesting && ai && (
        <SetupAssistant
          ai={ai}
          catalog={tools(items)}
          plan={
            intent
              ? {
                  ...emptyPlan,
                  host: plan.host,
                  server: plan.server,
                  defaultServer: plan.defaultServer,
                }
              : plan
          }
          initialProvider={
            intent
              ? ((initialModel ?? available[0])?.id
                  .split(":")[0]
                  .replace(/^local$/, "ollama") ?? "")
              : provider
          }
          initialModel={intent ? initialModel?.id : undefined}
          initialGoal={intent?.goal}
          quickSetup={intent && prefs ? prefs.schedule : undefined}
          editor={editor}
          done={() => showSettings()}
          reviewing={previous === "configure"}
          useModel={(id) => {
            setAssistant(id);
            setTour(previous === "configure" ? "configure" : "tools");
          }}
          back={backFromSetup}
          manual={() => {
            if (!macApp) return showSettings();
            setAssistant("");
            setTour("tools");
          }}
          connect={(provider) => {
            const item = items.find((i) => i.id === provider);
            return (
              item && (
                <Connection
                  inline
                  preferServer={plan.defaultServer}
                  host={plan.server ? plan.host : ""}
                  key={item.id}
                  item={item}
                  refresh={() => load(true)}
                />
              )
            );
          }}
          refresh={() => void load(true, true)}
          request={async (goal, id, signal) => {
            const response = await fetch("/api/models/setup", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ goal: setupGoal(goal), id }),
              signal,
            });
            const data = await response.json();
            if (!response.ok)
              throw Error(data.error || "Could not suggest tools. Try again.");
            return data.features;
          }}
          apply={saveDefaults}
          accept={(draft, id) => {
            if (!macApp) return showSettings();
            setAssistant(id);
            setAgentPlan(draft);
            setTour("configure");
          }}
        />
      )}
      {touring &&
        (touring === "note" ? (
          <SetupTour
            back={() => setTour(previous === "start" ? "start" : "tools")}
            open={showSettings}
            finish={() => void leave()}
            busy={busy}
            error={error}
          />
        ) : (
          <Suspense
            fallback={
              <p role="status" className="p-6 text-t2">
                Loading tools…
              </p>
            }
          >
            <AgentSetup
              step={touring}
              go={setTour}
              items={items}
              plan={plan}
              assist={() =>
                suggest(model?.id.split(":")[0].replace(/^local$/, "ollama"))
              }
              model={model}
              routes={ai?.routes}
              saveDefaults={saveDefaults}
              tutorial={() => {
                setPrevious("tools");
                setTour("note");
              }}
              change={setAgentPlan}
              settings={() => showSettings()}
              editor={editor}
              finish={() => void leave()}
              busy={busy}
              error={error}
            />
          </Suspense>
        ))}
      {settingsPage}
    </Suspense>
  );
}
