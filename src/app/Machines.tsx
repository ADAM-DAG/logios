import { useEffect, useState } from "react";
import { Tooltip } from "radix-ui";
import {
  ArrowRight,
  ChevronRight,
  Laptop,
  Plus,
  Server,
  X,
} from "lucide-react";
import { Button, Card, Sheet } from "@/ui";
import { macSettings, revealSettings } from "@/lib/services";
import { validHost, loginAddress } from "./agentPlan";
import { SetupArt } from "./SetupArt";

export type MachineResponse = {
  session?: string;
  planAccess?: "yes" | "update" | "unavailable";
  phase?:
    | "waiting"
    | "device"
    | "authorized"
    | "models"
    | "saving"
    | "connected"
    | "failed";
  code?: string;
  url?: string;
  models?: string[];
  details?: string;
  absent?: "yes";
  resume?: "yes";
  error?: string;
  hermes?: "yes" | "no";
  state?: "ready" | "running" | "existing" | "opened";
  hosts?: string[];
  startup?: string;
  connected?: string;
};
type Bridge = {
  postMessage: (body: Record<string, string>) => Promise<MachineResponse>;
};
export function machineBridge() {
  return (
    window as Window & {
      webkit?: { messageHandlers?: { linuxSetup?: Bridge } };
    }
  ).webkit?.messageHandlers?.linuxSetup;
}

export function ChatGPTMachine({
  server = false,
  viaHermes = false,
  disabled,
  open,
}: {
  server?: boolean;
  viaHermes?: boolean;
  disabled: boolean;
  open: () => void;
}) {
  const Icon = server ? Server : Laptop;
  const title = viaHermes
    ? "Use ChatGPT with Hermes"
    : server
      ? "Use ChatGPT on a server"
      : "Use ChatGPT on this Mac";
  return (
    <Button
      variant="ghost"
      aria-label={title}
      size="md"
      className="w-full h-auto py-3.5 px-4 gap-3 justify-start text-left whitespace-normal rounded-none text-t1"
      onClick={open}
      disabled={disabled}
    >
      <Icon className="shrink-0" size={20} />
      <span className="flex-1 min-w-0">
        <span className="block text-base">{title}</span>
        <span className="block text-sm text-t2 font-normal">
          {viaHermes
            ? "Run Hermes on Linux with your plan via Nous Portal."
            : server
              ? "Connect directly to Logios on Linux. No Hermes required."
              : "Connect your plan directly to the Mac app."}
        </span>
      </span>
      <ChevronRight className="shrink-0 text-t2" size={16} />
    </Button>
  );
}

export function OpenStack({
  host,
  close,
  local = false,
  saved = false,
  label,
  main = false,
  models = false,
}: {
  host: string;
  close: () => void;
  local?: boolean;
  saved?: boolean;
  label?: string;
  main?: boolean;
  models?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [remember, save] = useState(false);
  const [startup, setStartup] = useState(!local && main);
  async function connect() {
    setBusy(true);
    fail("");
    try {
      const data = await machineBridge()?.postMessage({
        action: "openStack",
        ...(models ? { section: "models" } : {}),
        target: local ? "mac" : "ssh",
        value: local ? "" : host,
        starter: "no",
        remember: remember || startup ? "yes" : "no",
        startup: startup ? "yes" : "no",
      });
      if (data?.state === "opened") {
        window.dispatchEvent(new Event("logios:machines"));
        close();
        if (!local)
          window.dispatchEvent(
            new CustomEvent("logios:managed", { detail: host }),
          );
      } else fail(data?.error ?? "Open this dashboard in the Logios Mac app.");
    } catch {
      fail("Couldn’t open the dashboard. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  if (saved && label)
    return (
      <div className="text-right">
        <Button disabled={busy} onClick={connect}>
          {busy ? "Connecting…" : label}
        </Button>
        {error && (
          <p role="alert" className="text-sm text-warn">
            {error}
          </p>
        )}
      </div>
    );
  if (saved)
    return (
      <div className="flex-1 min-w-0">
        <button
          className="w-full flex items-center gap-3 p-4 hover:bg-card-hover"
          onClick={connect}
          disabled={busy}
        >
          <Server size={18} />
          <span className="truncate">{busy ? "Connecting…" : host}</span>
        </button>
        {error && (
          <p role="alert" className="px-4 pb-3 text-sm text-warn">
            {error}
          </p>
        )}
      </div>
    );
  return (
    <>
      {!local && (
        <label className="flex items-center gap-2 text-sm text-t2">
          <input
            type="checkbox"
            className="accent-white"
            disabled={busy || startup}
            checked={remember || startup}
            onChange={(e) => save(e.target.checked)}
          />
          Remember this address on my Mac
        </label>
      )}
      {!local && (
        <label className="flex items-start gap-2 text-sm">
          <input
            className="mt-1 accent-white"
            type="checkbox"
            disabled={busy}
            checked={startup}
            onChange={(e) => setStartup(e.target.checked)}
          />
          <span>
            Open this dashboard on launch
            <span className="block text-t2">
              This Mac manages the server over SSH. No local setup needed.
            </span>
          </span>
        </label>
      )}
      <Button
        size="md"
        className="h-11"
        variant="solid"
        disabled={busy || (!local && !validHost(host))}
        onClick={connect}
      >
        {busy
          ? "Connecting…"
          : models
            ? "Open AI defaults on server"
            : "Open in Logios"}{" "}
        <ArrowRight size={16} />
      </Button>
      {error && (
        <p role="alert" className="text-sm text-warn">
          {error}
        </p>
      )}
    </>
  );
}

export function Machines({ welcome = false }: { welcome?: boolean }) {
  const [open, show] = useState(false);
  const [hosts, setHosts] = useState<string[]>([]);
  const [target, select] = useState<"mac" | "ssh">();
  const [host, setHost] = useState("");
  const [error, fail] = useState("");
  const [startup, setStartup] = useState("");
  async function refresh(forget?: string, local = false) {
    try {
      const result = await machineBridge()?.postMessage({
        action: local ? "startOnMac" : forget ? "forgetStack" : "listStacks",
        value: forget ?? "",
      });
      setHosts(result?.hosts?.filter(validHost) ?? []);
      setStartup(result?.startup ?? "");
      if (local || forget) window.dispatchEvent(new Event("logios:machines"));
    } catch {
      fail("Couldn’t update saved addresses.");
    }
  }
  function choose(name: string, local = false) {
    setHost(name);
    select(local ? "mac" : "ssh");
  }
  return (
    <>
      <Button
        size="md"
        className="h-9"
        variant={welcome ? "ghost" : "soft"}
        onClick={() => {
          fail("");
          select(undefined);
          show(true);
          void refresh();
        }}
      >
        <Server size={16} />
        {welcome ? "Open existing dashboard" : "Machines"}
      </Button>
      <Tooltip.Provider>
        <Sheet title="Machines" open={open} onOpenChange={show} width={460}>
          <div className="p-5 grid grid-cols-1 gap-4">
            <div className="max-w-[250px] w-full mx-auto">
              <SetupArt scene={target === "mac" ? "connect" : "ssh"} />
            </div>
            {!target ? (
              <>
                <h3 className="text-xl font-medium">Open another dashboard</h3>
                {startup && (
                  <div className="flex gap-2 items-center text-sm flex-wrap">
                    <span className="mr-auto break-all">
                      Opens on launch · {startup}
                    </span>
                    <Button onClick={() => void refresh(undefined, true)}>
                      Start on this Mac
                    </Button>
                  </div>
                )}
                <Card flush className="divide-y divide-line overflow-hidden">
                  {hosts.map((h) => (
                    <div key={h} className="flex items-center pr-2">
                      <OpenStack host={h} saved close={() => show(false)} />
                      {startup !== h && (
                        <Button variant="ghost" onClick={() => choose(h)}>
                          Startup options
                        </Button>
                      )}
                      <Button
                        aria-label={"Forget " + h}
                        variant="ghost"
                        onClick={() => void refresh(h)}
                      >
                        <X size={15} />
                      </Button>
                    </div>
                  ))}
                  <button
                    className="flex w-full p-4 items-center gap-3 hover:bg-card-hover"
                    onClick={() => choose("")}
                  >
                    <Plus size={18} />
                    Connect a server
                    <ChevronRight className="ml-auto" size={16} />
                  </button>
                  <button
                    className="flex w-full p-4 items-center gap-3 hover:bg-card-hover"
                    onClick={() => choose("", true)}
                  >
                    <Laptop size={18} />
                    Docker on this Mac
                    <ChevronRight className="ml-auto" size={16} />
                  </button>
                </Card>
                <p className="text-t2 text-sm">
                  For a running Logios installation. To install tools, use the
                  setup planner.
                </p>
                {error && (
                  <p className="text-warn" role="alert">
                    {error}
                  </p>
                )}
              </>
            ) : (
              <>
                <h3 className="text-xl font-medium">
                  {target === "mac" ? "Docker on this Mac" : "Connect over SSH"}
                </h3>
                {target === "ssh" && (
                  <label className="grid gap-2">
                    Server address
                    <input
                      autoCapitalize="none"
                      spellCheck={false}
                      autoComplete="off"
                      placeholder="user@server"
                      className="w-full min-w-0 border border-line-2 rounded-md p-3 bg-bg"
                      value={host}
                      onChange={(e) => setHost(loginAddress(e.target.value))}
                    />
                    <span className="text-sm text-t2">
                      {host && !validHost(host)
                        ? "Use a name or user@host without ports or commands."
                        : "Use a saved SSH name, Tailscale IP or MagicDNS name."}
                    </span>
                  </label>
                )}
                <OpenStack
                  host={host}
                  local={target === "mac"}
                  close={() => show(false)}
                />
                <Button variant="ghost" onClick={() => select(undefined)}>
                  Back to machines
                </Button>
              </>
            )}
          </div>
        </Sheet>
      </Tooltip.Provider>
    </>
  );
}

export function Manager({
  host,
  settings,
  dashboard,
  setup,
  error,
  busy,
}: {
  host: string;
  settings: () => void;
  dashboard: () => void;
  setup: () => void;
  error: string;
  busy: boolean;
}) {
  const [active, connected] = useState<boolean>();
  useEffect(() => {
    let current = true;
    function refresh() {
      machineBridge()
        ?.postMessage({ action: "listStacks", value: "" })
        .then((reply) => {
          if (current) connected(reply.connected === host);
        })
        .catch(() => {
          if (current) connected(false);
        });
    }
    refresh();
    window.addEventListener("logios:machines", refresh);
    return () => {
      current = false;
      window.removeEventListener("logios:machines", refresh);
    };
  }, [host]);
  return (
    <main aria-label="Manage Logios" className="h-full overflow-y-auto px-5">
      <div className="mx-auto max-w-lg flex flex-col min-h-full justify-center py-10 gap-5">
        <Laptop className="mx-auto" size={38} strokeWidth={1.4} />
        <div className="text-center">
          <h1 className="text-3xl font-semibold tracking-tight">
            Manage from this Mac
          </h1>
          <p className="mt-2 text-t2 text-balance break-words">
            Your services and accounts live on {host}. You can manage them here
            without installing anything else on this Mac.
          </p>
        </div>
        <Card flush className="divide-y divide-line overflow-hidden">
          <div className="flex items-center gap-3 p-4">
            <Server size={20} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{host}</span>
            {active === false ? (
              <OpenStack host={host} label="Reconnect" saved close={() => {}} />
            ) : (
              <span className="text-sm text-t2">
                {active ? "Connected" : "Checking…"}
              </span>
            )}
          </div>
          <button
            disabled={busy}
            className="w-full flex items-center p-4 gap-3 hover:bg-card-hover"
            onClick={setup}
          >
            <Plus size={20} /> Add services{" "}
            <ChevronRight className="ml-auto text-t2" size={16} />
          </button>
          <button
            disabled={busy}
            className="w-full flex items-center p-4 gap-3 hover:bg-card-hover"
            onClick={settings}
          >
            <Laptop size={20} /> {macSettings ? "Services on This Mac" : "Mac settings"}{" "}
            <ChevronRight className="ml-auto text-t2" size={16} />
          </button>
        </Card>
        <div className="flex flex-wrap gap-2 justify-center">
          {macSettings ? (
            <Button size="md" onClick={() => revealSettings("machines")}>
              Machines &amp; Stats
            </Button>
          ) : <Machines />}
          <Button variant="ghost" size="md" disabled={busy} onClick={dashboard}>
            Open Mac dashboard
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-warn">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
