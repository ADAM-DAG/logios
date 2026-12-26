import { useLayoutEffect, useRef, useState } from "react";
import { Tooltip } from "radix-ui";
import {
  ArrowLeft,
  ArrowRight,
  FolderOpen,
  LoaderCircle,
  Server,
} from "lucide-react";
import { Button, Card, Sheet } from "@/ui";
import { DockerGuide, Installer } from "./DockerGuide";
import { ServerSetup } from "./ServerSetup";
import type { ServerStage } from "./ServerGuide";
import { Command, SetupArt } from "./SetupArt";
import { validHost } from "./agentPlan";

type Action = "aiPlan" | "aiInstall" | "aiStatus";
type Result = { state?: "ready" | "running" | "existing"; error?: string };
type Bridge = {
  postMessage: (request: {
    action: Action | "shortcut";
    value: string;
    starter: "yes" | "no";
  }) => Promise<Result>;
};

export function ServerInstall({
  name,
  host: saved = "",
  disabled,
  existing,
}: {
  name: string;
  host?: string;
  disabled: boolean;
  existing: () => void;
}) {
  const [open, show] = useState(false);
  const [host, update] = useState("");
  const [stage, setStage] = useState<ServerStage>("choose");
  const [review, proceed] = useState(false);
  const [starter, download] = useState(false);
  const [busy, working] = useState<Action>();
  const [result, report] = useState<Result>({});
  const [message, notify] = useState("");
  const [attempted, mark] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const bridge = (
    window as Window & {
      webkit?: { messageHandlers?: { linuxSetup?: Bridge } };
    }
  ).webkit?.messageHandlers?.linuxSetup;
  const ready = result.state === "ready";
  const running = result.state === "running";
  const found = result.state === "existing";
  const ssh = " --ssh " + host;
  const flags =
    ssh +
    " --services ai --port 8787 --new-only" +
    (starter ? " --starter-models" : "");
  const stack = {
    host,
    check: "python3 logios.py agent plan" + flags,
    install: "python3 logios.py agent apply" + flags,
    status: "python3 logios.py agent status" + ssh,
    connect: "python3 logios.py connect" + ssh,
  };
  useLayoutEffect(() => {
    panel.current?.parentElement?.scrollTo(0, 0);
  }, [stage, review, result.state]);
  function connect() {
    show(false);
    existing();
  }
  function choose() {
    report({});
    notify("");
    download(false);
    mark(false);
    proceed(false);
    setStage(validHost(saved) ? "ssh" : "choose");
    update(validHost(saved) ? saved : "");
  }
  async function shortcut() {
    if (!bridge || !validHost(host)) return;
    try {
      const response = await bridge.postMessage({
        action: "shortcut",
        value: host,
        starter: "no",
      });
      notify(response.error ?? "Shortcut saved and selected in Finder.");
    } catch {
      notify("Couldn’t save here. Try a private folder or use Terminal below.");
    }
  }
  async function run(action: Action) {
    if (!bridge || busy || !validHost(host)) return;
    working(action);
    try {
      const response = await bridge.postMessage({
        action,
        value: host,
        starter: starter ? "yes" : "no",
      });
      if (action === "aiInstall" && response.error !== "Cancelled.") mark(true);
      report(response);
    } catch {
      if (action === "aiInstall") mark(true);
      report({
        error: "Couldn’t confirm the result. Check status before trying again.",
      });
    } finally {
      working(undefined);
    }
  }
  return (
    <>
      <Button
        size="md"
        disabled={disabled}
        onClick={() => {
          choose();
          show(true);
        }}
      >
        <Server size={15} /> Install on server
      </Button>
      <Tooltip.Provider>
        <Sheet
          open={open}
          onOpenChange={(v) => {
            if (!busy) show(v);
          }}
          width={review ? 500 : 850}
          title={name + " on Linux"}
        >
          <div
            ref={panel}
            className={
              review
                ? "grid grid-cols-1 gap-4 p-5"
                : "grid grid-cols-1 gap-5 p-5 md:gap-x-8 md:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] md:grid-rows-[auto_1fr]"
            }
          >
            {!review ? (
              <>
                {stage === "choose" && (
                  <div className="grid gap-3 self-center">
                    <SetupArt scene="ssh" />
                    <h3 className="text-2xl font-medium tracking-tight">
                      Choose your server
                    </h3>
                    <p className="text-t2">
                      Run Hermes and Ollama together on Linux. We’ll check the
                      machine first.
                    </p>
                  </div>
                )}
                <ServerSetup
                  stage={stage}
                  setStage={setStage}
                  host={host}
                  update={update}
                  planTools={() => {
                    if (validHost(host)) proceed(true);
                  }}
                  continueLabel="Review server install"
                  useExisting={connect}
                />
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 min-w-0 [overflow-wrap:anywhere]">
                    <Server size={17} className="shrink-0" />
                    {host}
                  </span>
                  <Button disabled={!!busy} variant="ghost" onClick={choose}>
                    <ArrowLeft size={14} /> Change server
                  </Button>
                </div>
                <Card className="text-center grid gap-2">
                  <div className="max-w-[245px] mx-auto w-full">
                    <SetupArt
                      scene={
                        running
                          ? "status"
                          : found
                            ? "connect"
                            : ready
                              ? "install"
                              : "check"
                      }
                    />
                  </div>
                  <h3 className="text-xl font-medium">
                    {running
                      ? "Hermes and Ollama are running"
                      : found
                        ? "Logios is already installed"
                        : "Hermes + Ollama"}
                  </h3>
                  <p className="text-sm text-t2">
                    {found
                      ? "Your installation is unchanged."
                      : "Private Linux dashboard · Docker · Port 8787"}
                  </p>
                </Card>
                {running || found ? (
                  <>
                    {found && (
                      <Button onClick={connect}>
                        Connect an existing provider
                      </Button>
                    )}
                    <h4 className="font-medium">Open the server dashboard</h4>
                    <p className="text-t2">
                      Save a private folder on this Mac. Double-click{" "}
                      <strong className="font-medium text-t1">
                        Open Logios.command
                      </strong>{" "}
                      in Finder and leave Terminal open.
                    </p>
                    <Button
                      variant="solid"
                      size="md"
                      className="h-11"
                      onClick={shortcut}
                    >
                      <FolderOpen size={16} /> Save dashboard shortcut
                    </Button>
                    {message && (
                      <span role="status" className="text-sm text-t2">
                        {message}
                      </span>
                    )}
                    <p className="text-sm text-t2">
                      {found
                        ? "If your dashboard already uses private HTTPS, sign in at that address instead."
                        : "In the server dashboard, open AI defaults, add a model if needed and run Test chat. Your Mac uses separate settings."}
                    </p>
                    <details className="border-t border-line pt-3">
                      <summary className="cursor-pointer">
                        Connect by hand
                      </summary>
                      <div className="grid gap-3 mt-4">
                        <Installer remote />
                        <Command value={stack.connect} />
                      </div>
                    </details>
                    <Button
                      variant="ghost"
                      size="md"
                      onClick={() => show(false)}
                    >
                      Done
                    </Button>
                  </>
                ) : (
                  <>
                    <p className="text-t2">
                      This creates a separate Logios dashboard on Linux. Your
                      Mac’s AI settings stay unchanged.
                    </p>
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        className="mt-1 accent-white"
                        disabled={!!busy || attempted}
                        checked={starter}
                        onChange={(e) => {
                          download(e.target.checked);
                          report({});
                        }}
                      />
                      <span>
                        Download starter models
                        <span className="block text-sm text-t2">
                          Qwen3 4B for Hermes and Qwen3-VL 2B for photos.
                          Several GB. You can add models later.
                        </span>
                      </span>
                    </label>
                    <p className="text-sm text-t2">
                      Allow 20 GB on the Docker disk and 12 GB of available RAM
                      for local AI. Hermes and Ollama use the MIT license.
                      Review model terms in LICENSES.md in the Terminal setup
                      folder.
                    </p>
                    {result.error && (
                      <p role="alert" className="text-warn">
                        {result.error}
                      </p>
                    )}
                    {busy ? (
                      <p role="status" className="flex gap-2 items-center">
                        <LoaderCircle className="animate-spin" size={17} />
                        {busy === "aiInstall"
                          ? "Installing on Linux. Keep Logios open."
                          : "Checking the server…"}
                      </p>
                    ) : (
                      <>
                        {bridge && (
                          <Button
                            variant="solid"
                            size="md"
                            className="h-11"
                            onClick={() =>
                              run(
                                ready
                                  ? "aiInstall"
                                  : attempted
                                    ? "aiStatus"
                                    : "aiPlan",
                              )
                            }
                          >
                            {ready
                              ? "Install Hermes and Ollama"
                              : attempted
                                ? "Check server status"
                                : "Check install plan"}{" "}
                            <ArrowRight size={16} />
                          </Button>
                        )}
                        {attempted && <Command value={stack.status} />}
                        <div className="grid gap-2 border-t border-line pt-4">
                          <p className="text-sm text-t2">
                            Prefer Terminal? Follow the steps on your Mac.
                          </p>
                          <Card flush>
                            <DockerGuide
                              remote
                              tools={["Hermes", "Ollama"]}
                              stack={stack}
                            />
                          </Card>
                        </div>
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </Sheet>
      </Tooltip.Provider>
    </>
  );
}
