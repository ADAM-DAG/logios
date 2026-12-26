import { useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Laptop,
  Server,
  Settings,
  SlidersHorizontal,
} from "lucide-react";
import { motion, MotionConfig } from "motion/react";
import { Tooltip } from "radix-ui";
import { page } from "@/lib/motion";
import { icons } from "@/lib/services";
import { Button, Card, Mark, Wordmark } from "@/ui";
import { ProviderIcon } from "@/ui/ProviderIcon";
import { setupProviders } from "./SetupAssistant";
import { SetupArt } from "./SetupArt";
import { SetupServer } from "./SetupServer";
import { Machines } from "./Machines";
import type { AI } from "./Models";
import { type Plan } from "./agentPlan";

export function SetupStart({
  plan,
  hosts,
  change,
  ai,
  assist,
  manual,
  tutorial,
  settings,
  busy,
  error,
  finish,
}: {
  plan: Plan;
  hosts: string[];
  change: (p: Plan) => void;
  ai: AI;
  assist: (id: string) => void;
  manual: () => void;
  tutorial: () => void;
  settings: () => void;
  busy: boolean;
  error: string;
  finish: () => void;
}) {
  const [adding, add] = useState(false);
  const linux = plan.defaultServer && plan.server;
  function useServer(host: string) {
    change({ ...plan, server: true, host, defaultServer: true });
    add(false);
  }
  const choices = setupProviders.filter(([id]) => id !== "chatgpt" || ai.plan);
  return (
    <MotionConfig reducedMotion="user">
      <Tooltip.Provider>
        <main
          aria-label="Logios setup"
          className="h-full overflow-y-auto px-4 sm:px-7"
        >
          <div className="mx-auto flex min-h-full flex-col max-w-[1080px]">
            <header className="flex items-center py-4 gap-1">
              <div className="flex gap-2 items-center mr-auto font-semibold text-lg">
                <Mark size={22} />
                <Wordmark />
              </div>
              <Button
                size="md"
                variant="ghost"
                aria-label="Settings"
                onClick={settings}
              >
                <Settings size={17} />
              </Button>
              <Button
                size="md"
                variant="ghost"
                disabled={busy}
                onClick={finish}
              >
                Skip setup <ArrowRight size={15} />
              </Button>
            </header>
            <motion.section
              initial="enter"
              animate="center"
              variants={page}
              custom={1}
              className="m-auto w-full max-w-[820px] py-3 sm:py-6"
            >
              <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">
                Welcome to Logios
              </h1>
              <p className="mt-2 text-t2 text-base">
                Choose a machine, then pick an assistant or set up your tools
                yourself.
              </p>
              <div className="mt-5 sm:mt-7 grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-9">
                <section className="min-w-0">
                  <h2 className="mb-3 text-lg font-medium">
                    Where should new services run?
                  </h2>
                  <Card flush className="overflow-hidden">
                    <div className="hidden md:block py-4 border-b border-line">
                      <SetupArt
                        scene="connect"
                        device={linux ? "linux" : "mac"}
                      />
                    </div>
                    <div className="divide-y divide-line">
                      <button
                        className="flex w-full p-4 gap-3 items-center hover:bg-card-hover"
                        aria-pressed={!linux}
                        onClick={() =>
                          change({ ...plan, defaultServer: false })
                        }
                      >
                        <Laptop size={19} />
                        This Mac
                        {!linux && <Check size={17} className="ml-auto" />}
                      </button>
                      <button
                        className="flex w-full p-4 gap-3 items-center hover:bg-card-hover"
                        aria-label="Linux server"
                        aria-pressed={!!linux}
                        onClick={() =>
                          plan.host && !linux ? useServer(plan.host) : add(true)
                        }
                      >
                        <Server size={19} className="shrink-0" />
                        <span className="truncate">
                          {plan.host || "Linux server"}
                        </span>
                        {linux ? (
                          <Check size={17} className="ml-auto shrink-0" />
                        ) : (
                          <ChevronRight size={16} className="ml-auto text-t2" />
                        )}
                      </button>
                      {hosts
                        .filter((h) => h !== plan.host)
                        .map((h) => (
                          <button
                            key={h}
                            aria-label={h}
                            className="flex w-full p-4 gap-3 items-center hover:bg-card-hover"
                            onClick={() => useServer(h)}
                          >
                            <Server size={18} className="shrink-0" />
                            <span className="truncate">{h}</span>
                            <span className="ml-auto text-t2 text-sm">
                              Saved
                            </span>
                          </button>
                        ))}
                    </div>
                  </Card>
                  <div className="mt-2 sm:mt-3">
                    <Machines welcome />
                  </div>
                </section>
                <section className="min-w-0">
                  <h2 className="mb-3 text-lg font-medium">
                    Who should help with setup?
                  </h2>
                  <Card flush className="divide-y divide-line overflow-hidden">
                    {choices.map(([id, name, detail]) => {
                      const Icon = icons[id];
                      const connected = ai.models.some(
                        (m) =>
                          !(ai.needsStarter && m.id === "hermes") &&
                          m.id.split(":")[0] ===
                            (id === "ollama" ? "local" : id),
                      );
                      return (
                        <button
                          key={id}
                          aria-label={name}
                          onClick={() => assist(id)}
                          className="group w-full flex gap-4 items-center text-left px-4 py-2.5 sm:py-3.5 hover:bg-card-hover transition-colors"
                        >
                          {id === "chatgpt" ? (
                            <ProviderIcon
                              provider="chatgpt"
                              color="currentColor"
                              className="size-[21px]"
                            />
                          ) : (
                            <Icon
                              size={21}
                              strokeWidth={1.7}
                              className="shrink-0"
                            />
                          )}
                          <span className="flex-1 min-w-0">
                            <span className="block font-medium">{name}</span>
                            <span className="block text-t2 text-sm">
                              {connected ? "Ready to help" : detail}
                            </span>
                          </span>
                          <ChevronRight
                            className="text-t2 group-hover:text-t1 shrink-0"
                            size={16}
                          />
                        </button>
                      );
                    })}
                  </Card>
                  <Button
                    size="md"
                    className="w-full mt-3 h-11"
                    onClick={manual}
                  >
                    <SlidersHorizontal size={16} />
                    Set up manually
                    <ArrowRight size={15} />
                  </Button>
                </section>
              </div>
              {error && (
                <p role="alert" className="mt-4 text-warn">
                  {error}
                </p>
              )}
            </motion.section>
            <footer className="border-t border-line flex justify-end py-3">
              <Button size="md" variant="ghost" onClick={tutorial}>
                <BookOpen size={16} />
                Setup tour
              </Button>
            </footer>
          </div>
        </main>
        {adding && (
          <SetupServer
            saved={plan.host}
            close={() => add(false)}
            apply={useServer}
            existing={() => {
              change({ ...plan, defaultServer: false });
              add(false);
              manual();
            }}
          />
        )}
      </Tooltip.Provider>
    </MotionConfig>
  );
}
