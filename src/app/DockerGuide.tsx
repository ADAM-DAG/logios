import { ConnectionGuide } from "./ConnectionHelp";
import { Tooltip } from "radix-ui";
import { useState, useRef, useLayoutEffect } from "react";
import { motion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  FolderOpen,
  Laptop,
  Server,
  Terminal,
} from "lucide-react";
import { Button, Card, Sheet } from "@/ui";
import { rise } from "@/lib/motion";
import { Command, SetupArt } from "./SetupArt";
import { nousSettings, type setupCommands } from "./agentPlan";

type Stack = ReturnType<typeof setupCommands>[number];

function Installer({ remote }: { remote: boolean }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const bridge = (
    window as Window & {
      webkit?: {
        messageHandlers?: {
          linuxSetup?: {
            postMessage: (request: {
              action: string;
              value: string;
            }) => Promise<{ error?: string }>;
          };
        };
      };
    }
  ).webkit?.messageHandlers?.linuxSetup;
  return (
    <>
      {bridge && (
        <>
          <Button
            size="md"
            className="h-10 justify-self-start"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const result = await bridge.postMessage({
                  action: "installer",
                  value: "",
                });
                setMessage(
                  result.error ?? "Installer saved and selected in Finder.",
                );
              } catch {
                setMessage(
                  "Couldn’t save here. Choose another folder or use the manual steps below.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <FolderOpen size={16} />
            Save installer folder
          </Button>
          {message && (
            <span className="text-sm text-t2" role="status">
              {message}
            </span>
          )}
        </>
      )}
      <ConnectionGuide topic="installer" label="Extract by hand" />
      <div className="border-t border-line pt-4 grid gap-2">
        <h4 className="flex items-center gap-2 font-medium">
          <Terminal size={16} />
          Open Terminal in that folder
        </h4>
        <p className="text-t2">
          Type <code className="text-t1">cd</code> and a space. Drag the folder
          containing logios.py into Terminal, then press Return.
        </p>
        <p className="text-sm text-t2">
          {remote
            ? "Use Python 3.9+ on both machines and Docker with Compose on Linux."
            : "Use Python 3.9+ and Docker with Compose on this Mac."}{" "}
          Keep this folder to reconnect.
        </p>
      </div>
    </>
  );
}

export function DockerGuide({
  stack,
  tools,
  remote,
  dialog,
}: {
  stack: Stack;
  tools: string[];
  remote: boolean;
  dialog?: { open: boolean; show: (open: boolean) => void };
}) {
  const [manualOpen, toggle] = useState(false);
  const { open, show } = dialog ?? { open: manualOpen, show: toggle };
  const [index, go] = useState(0);
  const [approved, approve] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    panel.current?.parentElement?.scrollTo(0, 0);
  }, [index]);
  const steps = [
    {
      scene: "folder",
      title: "Get the installer",
      detail: "Save a private copy on this Mac, or reuse this version.",
    },
    {
      scene: "check",
      title: "Check the plan",
      detail:
        "Run this in Mac Terminal. The installer checks the target without starting a stack. “agent” runs the local installer without AI.",
      command: stack.check,
    },
    {
      scene: "install",
      title: "Install your tools",
      detail:
        "Run only if you approve the downloads, licenses and disk use. Leave Terminal open until the installer finishes.",
      command: stack.install,
    },
    {
      scene: "status",
      title: "Check the services",
      detail:
        "Look for “running” and “up” for each service. If a check fails, resolve the reported issue and review the plan again before retrying.",
      command: stack.status,
    },
    ...(stack.hermes
      ? [
          {
            scene: "ssh" as const,
            title: "Connect Hermes",
            detail: stack.sharePlan ? (
              <>
                Enable Plan sharing in{" "}
                <a
                  className="underline"
                  href={nousSettings}
                  target="_blank"
                  rel="noreferrer"
                >
                  Nous Portal ↗
                </a>
                . Sign in with the same Nous account and verify your GPT model
                is covered before approving the restart.
              </>
            ) : (
              "Sign in privately on this server. Choose a model, then approve the Hermes restart. Keep device codes and keys out of chat."
            ),
            command: stack.hermes,
          },
        ]
      : []),
    {
      scene: "connect",
      title: "Open your dashboard",
      detail:
        "Run this privately. Claim new accounts and verify the tools in the dashboard that opens." +
        (remote ? " Keep Terminal open for the SSH tunnel." : ""),
      command: stack.connect,
    },
  ] as const;
  const step = steps[index];
  const Icon = remote ? Server : Laptop;
  return (
    <>
      {!dialog && (
        <Button variant="ghost" size="md" onClick={() => show(true)}>
          <Terminal size={15} />
          Use Terminal instead
        </Button>
      )}
      <Tooltip.Provider>
        <Sheet
          title="Docker setup"
          width={492}
          open={open}
          onOpenChange={show}
          footer={
            <div className="flex flex-wrap justify-between items-center gap-2">
              <Button
                size="md"
                variant="ghost"
                className="h-10"
                onClick={() => (index ? go(index - 1) : show(false))}
              >
                <ArrowLeft size={15} />
                {index ? "Previous" : "Review"}
              </Button>
              <Button
                size="md"
                variant="solid"
                className="h-10"
                disabled={index === 1 && !approved}
                onClick={() =>
                  index === steps.length - 1 ? show(false) : go(index + 1)
                }
              >
                {
                  [
                    "Folder ready",
                    "Review install",
                    "Check status",
                    ...(stack.hermes ? ["Set up Hermes"] : []),
                    "Connect",
                    "Back to review",
                  ][index]
                }
                <ArrowRight size={16} />
              </Button>
            </div>
          }
        >
          <div ref={panel} className="p-5 grid grid-cols-1 gap-4">
            <div className="flex gap-2 items-center">
              <Icon size={17} className="shrink-0" />
              <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
                {stack.host}
              </span>
              <span className="text-sm text-t2">
                Step {index + 1} of {steps.length}
              </span>
            </div>
            <div className="flex gap-1">
              {steps.map(({ scene }, i) => (
                <span
                  key={scene}
                  className={
                    "h-1 rounded-full flex-1 " +
                    (i <= index ? "bg-t1" : "bg-fill")
                  }
                />
              ))}
            </div>
            <motion.div
              key={index}
              variants={rise}
              initial="hidden"
              animate="show"
              className="min-w-0 grid gap-4"
              aria-live="polite"
            >
              <Card className="text-center grid gap-1 py-3">
                <div className="max-w-[258px] mx-auto w-full">
                  <SetupArt scene={step.scene} />
                </div>
                <p className="text-t2 text-sm">{tools.join(" · ")}</p>
              </Card>
              <div className="grid gap-2">
                <h3 className="text-2xl font-medium tracking-tight">
                  {step.title}
                </h3>
                <p className="text-t2">{step.detail}</p>
              </div>
              {step.scene === "folder" ? (
                <Installer remote={remote} />
              ) : (
                <Command value={step.command} />
              )}
              {step.scene === "check" && (
                <>
                  <p className="text-sm text-t2">
                    Check free space on the Docker disk and the proposed ports.
                    For an existing installation, go back to Details and reuse
                    services.
                  </p>
                  <label className="flex gap-2 items-start">
                    <input
                      type="checkbox"
                      className="mt-1 accent-white"
                      checked={approved}
                      onChange={(e) => approve(e.target.checked)}
                    />
                    The plan says “ok” is true and “installed” is false. I
                    checked the target.
                  </label>
                </>
              )}
              {step.scene === "install" && (
                <div className="grid gap-2 text-sm text-t2">
                  <p>
                    Review LICENSES.md in the installer folder.
                    {stack.install.includes("automation") &&
                      " n8n has separate terms."}
                  </p>
                  {stack.install.includes("--starter-models") && (
                    <p className="text-warn">
                      Includes both Qwen starter downloads. Allow several GB.
                    </p>
                  )}
                  <p>
                    After a partial installation, check status first. Preserve
                    existing volumes and credentials.
                  </p>
                </div>
              )}
              {step.scene === "connect" && (
                <p className="text-t2 text-sm">
                  Use this command again to reconnect. The dashboard has its own
                  settings and data.
                </p>
              )}
            </motion.div>
          </div>
        </Sheet>
      </Tooltip.Provider>
    </>
  );
}
