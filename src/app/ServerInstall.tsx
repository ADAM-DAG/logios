import { useLayoutEffect, useRef, useState } from "react";
import { Tooltip } from "radix-ui";
import { ArrowLeft, Server } from "lucide-react";
import { Button, Sheet } from "@/ui";
import { ChatGPTMachine } from "./Machines";
import { defaultProvider } from "./HermesProvider";
import { StackPanel } from "./StackPanel";
import { ServerSetup } from "./ServerSetup";
import type { ServerStage } from "./ServerGuide";
import { SetupArt } from "./SetupArt";
import { validHost, chatGPTViaNous, hermesLoginProvider } from "./agentPlan";

export function ServerInstall({
  name,
  chatGPT = false,
  host: saved = "",
  disabled,
  primary,
  existing,
}: {
  name: string;
  chatGPT?: boolean;
  host?: string;
  disabled: boolean;
  primary?: boolean;
  existing: () => void;
}) {
  const [open, show] = useState(false);
  const [host, update] = useState("");
  const [stage, setStage] = useState<ServerStage>("choose");
  const [review, proceed] = useState(false);
  const hermes = name === "Hermes";
  const [provider, select] = useState(hermes ? defaultProvider : "ollama");
  const local = provider === "ollama";
  const direct = chatGPT && provider !== chatGPTViaNous;
  const profile = direct ? "core" : local ? "ai" : "hermes";
  const [starter, download] = useState(false);
  const [busy, working] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const ssh = " --ssh " + host;
  const flags =
    ssh +
    " --services " +
    profile +
    " --port 8787 --new-only" +
    (starter ? " --starter-models" : "");
  const stack = {
    host,
    check: "python3 logios.py agent plan" + flags,
    install: "python3 logios.py agent apply" + flags,
    status: "python3 logios.py agent status" + ssh,
    connect: "python3 logios.py connect" + ssh,
    sharePlan: provider === chatGPTViaNous,
    hermes:
      direct || local
        ? undefined
        : "python3 logios.py hermes" +
          ssh +
          " --provider " +
          hermesLoginProvider(provider),
  };
  useLayoutEffect(() => {
    panel.current?.parentElement?.scrollTo(0, 0);
  }, [stage, review]);
  function connect() {
    show(false);
    existing();
  }
  function choose() {
    download(false);
    proceed(false);
    setStage(validHost(saved) ? "ssh" : "choose");
    update(validHost(saved) ? saved : "");
  }
  function start() {
    choose();
    proceed(validHost(saved));
    show(true);
  }
  return (
    <>
      {chatGPT ? (
        <div className="divide-y divide-line">
          <ChatGPTMachine
            server
            disabled={disabled}
            open={() => {
              select(defaultProvider);
              start();
            }}
          />
          <ChatGPTMachine
            server
            viaHermes
            disabled={disabled}
            open={() => {
              select(chatGPTViaNous);
              start();
            }}
          />
        </div>
      ) : (
        <Button
          size="md"
          variant={primary ? "solid" : "soft"}
          disabled={disabled}
          onClick={start}
        >
          <Server size={15} /> Install on server
        </Button>
      )}
      <Tooltip.Provider>
        <Sheet
          open={open}
          onOpenChange={(v) => {
            if (!busy) show(v);
          }}
          width={review ? 500 : 850}
          title={
            chatGPT && !direct
              ? "ChatGPT with Hermes on Linux"
              : name + " on Linux"
          }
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
                      {direct
                        ? "Connect your ChatGPT plan directly to Logios on a private Linux server you control."
                        : chatGPT
                          ? "Run Hermes on your server and share your ChatGPT plan through Nous Portal."
                          : hermes
                            ? "Choose a provider or use local models through Hermes on Linux."
                            : "Run Hermes and Ollama together on Linux."}{" "}
                      We’ll check the machine first.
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
                  <span
                    className="text-sm text-t2 min-w-0 truncate"
                    title={host}
                  >
                    {host} · Linux
                  </span>
                  <Button disabled={!!busy} variant="ghost" onClick={choose}>
                    <ArrowLeft size={14} /> Change server
                  </Button>
                </div>
                <StackPanel
                  key={provider}
                  stack={stack}
                  main={host === saved && (primary || chatGPT)}
                  provider={direct ? undefined : provider}
                  changeProvider={
                    hermes
                      ? (id) => {
                          select(id);
                          download(false);
                        }
                      : undefined
                  }
                  profiles={[profile]}
                  remote
                  starter={starter}
                  tools={
                    direct
                      ? ["Logios dashboard"]
                      : local
                        ? ["Hermes", "Ollama"]
                        : ["Hermes"]
                  }
                  existing={chatGPT ? undefined : connect}
                  changeStarter={download}
                  close={() => show(false)}
                  working={working}
                />
              </>
            )}
          </div>
        </Sheet>
      </Tooltip.Provider>
    </>
  );
}
