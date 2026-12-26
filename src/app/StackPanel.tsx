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
import { HermesProvider, HermesSignIn } from "./HermesProvider";
import { SetupArt } from "./SetupArt";
import { validHost, type setupCommands } from "./agentPlan";

type Stack = ReturnType<typeof setupCommands>[number];
type Props = {
  stack: Stack;
  profiles: string[];
  provider?: string;
  remote: boolean;
  split?: boolean;
  starter: boolean;
  tools: string[];
};
type Action = "aiPlan" | "aiInstall" | "aiStatus";

export function StackPanel({
  stack,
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
  const [pending, setPending] = useState<Action>();
  const [attempted, tried] = useState(false);
  const bridge = machineBridge();
  const ai = profiles.includes("ai");
  const ready = state === "ready";
  const running = state === "running";
  const found = state === "existing";
  const aiOnly = ai && profiles.length === 1;
  const hermesOnly = profiles.length === 1 && profiles[0] === "hermes";
  const setupProvider =
    remote &&
    ((running && profiles.includes("hermes")) || (found && hasProvider));
  const title = running
    ? hermesOnly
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
    try {
      const result = await bridge.postMessage({
        action,
        value: remote ? stack.host : "",
        target: remote ? "ssh" : "mac",
        profiles: profiles.join(","),
        starter: starter ? "yes" : "no",
        split: split ? "yes" : "no",
      });
      if (action === "aiInstall" && result.error !== "Cancelled.") tried(true);
      installed(result.hermes === "yes");
      setState(result.state === "opened" ? undefined : result.state);
      fail(result.error ?? "");
    } catch {
      if (action === "aiInstall") tried(true);
      setState(undefined);
      fail(
        "Couldn’t confirm the result. Check Docker and Python 3.9+ on the selected machine.",
      );
    } finally {
      setPending(undefined);
      working(false);
    }
  }
  const label = remote ? stack.host : "Docker on this Mac";
  return (
    <>
      {changeProvider && provider && !running && !found ? (
        <>
          <HermesProvider
            value={provider}
            disabled={!!pending || attempted}
            change={changeProvider}
          />
          {ai ? null : (
            <p className="text-sm text-t2">
              {provider === "openai-codex"
                ? "After installation, sign in with a device code. Hermes uses your ChatGPT plan on the server."
                : "Choose a model privately in Terminal after installation. Your provider’s usage charges may apply."}
            </p>
          )}
        </>
      ) : (
        <Card className="text-center grid gap-2">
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
          <h3 className="text-xl font-medium">{title}</h3>
          <p className="text-sm text-t2 [overflow-wrap:anywhere]">
            {label}
            {!running && !found && " · Port " + (split ? 19887 : 8787)}
          </p>
        </Card>
      )}
      {running || found ? (
        <>
          {setupProvider ? (
            <HermesSignIn
              host={stack.host}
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
          <OpenStack host={stack.host} local={!remote} close={close} />
          {running && ai && (
            <p className="text-sm text-t2">
              In AI defaults, add a model if needed and run Test chat.
            </p>
          )}
          {found && existing && (
            <Button onClick={existing}>Connect an existing provider</Button>
          )}
          <Button variant="ghost" onClick={close}>
            Done
          </Button>
        </>
      ) : (
        <>
          <p className="text-t2">
            {ready
              ? "Checks passed. Review the install on your Mac to start."
              : changeProvider
                ? "Includes a private dashboard on port 8787. Existing installations stay unchanged."
                : "This creates a private Docker dashboard. Existing installations stay unchanged."}
          </p>
          {ai && changeStarter && (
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
          {ai && (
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
          {error && (
            <p role="alert" className="text-warn">
              {error}
            </p>
          )}
          {pending ? (
            <p role="status" className="flex gap-2 items-center">
              <LoaderCircle className="animate-spin" size={17} />
              {pending === "aiInstall"
                ? "Installing tools. Keep Logios open."
                : "Checking this machine…"}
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
                    {aiOnly
                      ? "Install Hermes and Ollama"
                      : hermesOnly
                        ? "Install Hermes"
                        : "Install tools"}
                  </>
                ) : attempted ? (
                  "Check server status"
                ) : (
                  "Check install plan"
                )}
              </Button>
            )
          )}
        </>
      )}
      {!pending && <DockerGuide stack={stack} tools={tools} remote={remote} />}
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
