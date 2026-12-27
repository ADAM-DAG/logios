import { useState } from "react";
import {
  Check,
  ChevronRight,
  Laptop,
  LoaderCircle,
  Server,
} from "lucide-react";
import { Tooltip } from "radix-ui";
import { Button, Card, Sheet } from "@/ui";
import { machineBridge, OpenStack } from "./Machines";
import { DockerGuide } from "./DockerGuide";
import { deviceLogin, HermesProvider, HermesSignIn } from "./HermesProvider";
import { SetupArt } from "./SetupArt";
import { chatGPTViaNous, validHost, type setupCommands } from "./agentPlan";

type Stack = ReturnType<typeof setupCommands>[number];
type Props = {
  stack: Stack;
  profiles: string[];
  provider?: string;
  remote: boolean;
  split?: boolean;
  main?: boolean;
  starter: boolean;
  tools: string[];
};
type Action = "aiUpdate" | "aiPlan" | "aiInstall" | "aiStatus" | "aiResume";

export function StackPanel({
  stack,
  main,
  profiles,
  remote,
  split,
  starter,
  tools,
  close,
  working,
  existing,
  changeStarter,
  provider,
  changeProvider,
}: Props & {
  close: () => void;
  working: (value: boolean) => void;
  existing?: () => void;
  changeProvider?: (id: string) => void;
  changeStarter?: (value: boolean) => void;
}) {
  const [state, setState] = useState<"ready" | "running" | "existing">();
  const [hasProvider, installed] = useState(false);
  const [error, fail] = useState("");
  const [details, report] = useState("");
  const [resume, canResume] = useState(false);
  const [pending, setPending] = useState<Action>();
  const [signingIn, setSigningIn] = useState(false);
  const [attempted, tried] = useState(false);
  const bridge = machineBridge();
  const direct = profiles.length === 1 && profiles[0] === "core";
  const [access, setAccess] = useState<"yes" | "update" | "unavailable">();
  const ai = profiles.includes("ai");
  const ready = state === "ready";
  const running = state === "running";
  const found = state === "existing";
  const aiOnly = ai && profiles.length === 1;
  const hermesOnly = profiles.length === 1 && profiles[0] === "hermes";
  const setupProvider =
    !direct &&
    remote &&
    ((running && profiles.includes("hermes")) || (found && hasProvider));
  const title =
    attempted && !running && !found
      ? "Service status"
      : running
        ? direct
          ? "Your dashboard is running"
          : hermesOnly
            ? "Hermes is running"
            : aiOnly
              ? "Hermes and Ollama are running"
              : "Your tools are running"
        : found
          ? "Logios is already installed"
          : aiOnly
            ? "Hermes + Ollama"
            : tools.join(" · ");
  async function run(action: Action) {
    if (!bridge || pending || (remote && !validHost(stack.host))) return;
    working(true);
    setPending(action);
    fail("");
    report("");
    canResume(false);
    try {
      const result = await bridge.postMessage({
        action,
        value: remote ? stack.host : "",
        target: remote ? "ssh" : "mac",
        profiles: profiles.join(","),
        starter: starter ? "yes" : "no",
        split: split ? "yes" : "no",
      });
      if (action === "aiUpdate" && result.error) {
        setState(undefined);
        fail(result.error);
        return;
      }
      setAccess(result.planAccess);
      if (result.absent === "yes") tried(false);
      else if (
        (action === "aiInstall" && result.error !== "Cancelled.") ||
        action === "aiResume" ||
        action === "aiStatus"
      )
        tried(true);
      canResume(result.resume === "yes");
      report(result.details ?? "");
      installed(result.hermes === "yes");
      setState(result.state === "opened" ? undefined : result.state);
      fail(result.error ?? "");
    } catch {
      if (action !== "aiPlan" && action !== "aiUpdate") tried(true);
      setState(undefined);
      fail(
        "The connection to " +
          label +
          " was interrupted. Check SSH access and Python 3.9 or later.",
      );
    } finally {
      setPending(undefined);
      working(false);
    }
  }
  const label = remote ? stack.host : "Docker on this Mac";
  return (
    <>
      {changeProvider && provider && !running && !found && !attempted ? (
        <>
          <HermesProvider
            value={provider}
            disabled={!!pending || attempted}
            change={changeProvider}
          />
          {ai || provider === chatGPTViaNous ? null : (
            <p className="text-sm text-t2">
              {deviceLogin(provider)
                ? "Sign in here after installation and choose a model. Provider fees may apply."
                : "Choose a model privately in Terminal after installation. Your provider’s usage charges may apply."}
            </p>
          )}
        </>
      ) : (
        <Card className="text-center grid gap-2">
          {!attempted && (
            <div className="max-w-[240px] mx-auto w-full">
              <SetupArt
                connected={running}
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
          )}
          <h3 className="text-xl font-medium">{title}</h3>
          <p className="text-sm text-t2 [overflow-wrap:anywhere]">
            {label}
            {!running && !found && " · Port " + (split ? 19887 : 8787)}
          </p>
        </Card>
      )}
      {details && (
        <p className="text-sm text-t2" role="status">
          {details}
        </p>
      )}
      {error && (
        <p role="alert" className="text-warn">
          {error}
        </p>
      )}
      {found && !direct && !signingIn && (
        <Button disabled={!!pending} onClick={() => run("aiStatus")}>
          {pending ? "Checking services…" : "Check server status"}
        </Button>
      )}
      {running || found ? (
        <>
          {direct ? (
            <p className="text-t2">
              {access === "update"
                ? "This server runs an older dashboard. Update it to connect your ChatGPT plan directly. Your services and data stay in place."
                : access === "unavailable"
                  ? "Start your private dashboard and check again. ChatGPT sign-in needs the private SSH connection."
                  : "In AI defaults, choose Connect ChatGPT plan. Approve Logios in your browser, then choose a model and save."}
            </p>
          ) : setupProvider ? (
            <HermesSignIn
              host={stack.host}
              onActivity={setSigningIn}
              provider={provider && provider !== "ollama" ? provider : "all"}
            />
          ) : (
            <p className="text-t2">
              {found
                ? profiles.includes("hermes")
                  ? "This installation doesn’t include standalone Hermes. Open its dashboard to check existing providers, or enable Hermes with a provider in the Docker setup wizard."
                  : "Keep your current installation and open its dashboard."
                : "Switch between dashboards at the top of the window. Each machine keeps its own data."}
            </p>
          )}
          {direct && access === "update" ? (
            <Button
              size="md"
              variant="solid"
              disabled={!!pending}
              onClick={() => run("aiUpdate")}
            >
              {pending ? "Updating dashboard…" : "Update dashboard"}
            </Button>
          ) : direct && access === "unavailable" ? (
            <Button disabled={!!pending} onClick={() => run("aiPlan")}>
              Check dashboard
            </Button>
          ) : (
            !signingIn && (
              <OpenStack
                host={stack.host}
                local={!remote}
                main={main}
                close={close}
                models={direct}
              />
            )
          )}
          {running && ai && (
            <p className="text-sm text-t2">
              In AI defaults, add a model if needed and run Test chat.
            </p>
          )}
          {found && existing && !signingIn && (
            <Button onClick={existing}>Connect an existing provider</Button>
          )}
          {!signingIn && (
            <Button variant="ghost" onClick={close}>
              Done
            </Button>
          )}
        </>
      ) : (
        <>
          {provider === chatGPTViaNous &&
            profiles.includes("hermes") &&
            !attempted && (
              <p className="text-sm text-t2">
                After installation, link ChatGPT to a free Nous account and sign
                in to Hermes. Requests go through Nous. Other models and tools
                may cost extra.
              </p>
            )}
          <p className="text-t2">
            {attempted
              ? resume
                ? "Allow a minute for startup, then check again. You can also start the saved services without changing your selection."
                : "Check which services started on " +
                  label +
                  ". This won’t reinstall anything."
              : ready
                ? "Docker and port checks passed. Install on " +
                  label +
                  " when you’re ready."
                : direct
                  ? "Logios uses your plan directly. No Hermes or local models are needed. Sign in again after a dashboard restart."
                  : changeProvider
                    ? "Includes a private dashboard on port 8787. Existing installations stay unchanged."
                    : "This creates a private Docker dashboard. Existing installations stay unchanged."}
          </p>
          {ai && changeStarter && !attempted && (
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                className="mt-1 accent-white"
                disabled={!!pending || attempted}
                checked={starter}
                onChange={(e) => {
                  changeStarter(e.target.checked);
                  setState(undefined);
                  fail("");
                }}
              />
              <span>
                Download starter models
                <span className="block text-sm text-t2">
                  Qwen3 4B and Qwen3-VL 2B · several GB
                </span>
              </span>
            </label>
          )}
          {ai && !attempted && (
            <p className="text-sm text-t2">
              {!changeStarter &&
                (starter
                  ? "Includes both Qwen starter models. "
                  : "No starter models. ")}
              Allow 20 GB of Docker storage and 12 GB of available RAM for local
              AI.
            </p>
          )}
          {profiles.includes("automation") && (
            <a
              href="https://docs.n8n.io/sustainable-use-license/"
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-4"
            >
              Review n8n terms before installing ↗
            </a>
          )}
          {resume && !pending && (
            <Button size="md" onClick={() => run("aiResume")}>
              Start saved services
            </Button>
          )}
          {pending ? (
            <p role="status" className="flex gap-2 items-center">
              <LoaderCircle className="animate-spin" size={17} />
              {pending === "aiInstall" || pending === "aiResume"
                ? "Starting services on " + label + ". Keep Logios open."
                : pending === "aiStatus"
                  ? "Checking services on " + label + "…"
                  : "Checking Docker and required ports…"}
            </p>
          ) : (
            bridge && (
              <Button
                size="md"
                variant="solid"
                className="h-11"
                onClick={() =>
                  run(ready ? "aiInstall" : attempted ? "aiStatus" : "aiPlan")
                }
              >
                {ready ? (
                  <>
                    <Check size={16} />
                    {direct
                      ? "Install dashboard"
                      : aiOnly
                        ? "Install Hermes and Ollama"
                        : hermesOnly
                          ? "Install Hermes"
                          : "Install tools"}
                  </>
                ) : attempted ? (
                  remote ? (
                    "Check server status"
                  ) : (
                    "Check service status"
                  )
                ) : (
                  "Check install plan"
                )}
              </Button>
            )
          )}
        </>
      )}
      {!signingIn && !pending && (
        <DockerGuide stack={stack} tools={tools} remote={remote} />
      )}
    </>
  );
}

export function PlanTarget({
  open,
  show,
  ...props
}: Props & { open: boolean; show: (open: boolean) => void }) {
  const [busy, working] = useState(false);
  const Icon = props.remote ? Server : Laptop;

  return (
    <>
      <button
        className="flex gap-3 items-center p-4 text-left w-full hover:bg-card-hover"
        aria-label={"Docker setup · " + props.stack.host}
        onClick={() => show(true)}
      >
        <Icon size={20} className="shrink-0 text-t2" />
        <span className="flex-1 min-w-0 [overflow-wrap:anywhere]">
          {props.stack.host}
          <span className="block text-sm text-t2">
            {props.tools.join(" · ")}
          </span>
        </span>
        <ChevronRight className="text-t2" size={16} />
      </button>
      {!machineBridge() ? (
        <DockerGuide {...props} dialog={{ open, show }} />
      ) : (
        <Tooltip.Provider>
          <Sheet
            title="Set up tools"
            open={open}
            width={490}
            onOpenChange={(v) => {
              if (!busy) show(v);
            }}
          >
            <div className="p-5 grid grid-cols-1 gap-4">
              <StackPanel
                {...props}
                working={working}
                close={() => show(false)}
              />
            </div>
          </Sheet>
        </Tooltip.Provider>
      )}
    </>
  );
}
