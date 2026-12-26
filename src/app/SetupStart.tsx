import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  Laptop,
  Server,
  Settings,
  SlidersHorizontal,
} from "lucide-react";
import { motion, MotionConfig } from "motion/react";
import { Tooltip } from "radix-ui";
import { page, spring } from "@/lib/motion";
import { Button, Mark } from "@/ui";
import { SetupProviders } from "./SetupProviders";
import { SetupServer } from "./SetupServer";
import { Machines } from "./Machines";
import type { AI } from "./Models";
import type { Plan } from "./agentPlan";
import "./welcome.css";

function useWelcome(intro: boolean) {
  const root = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = root.current;
    if (
      !node ||
      !intro ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const mark = node.querySelector<SVGSVGElement>(".welcome-mark")!;
    // Start the real mark in the window centre, then move it to its own
    // position above the title. No second logo or splash screen to dismiss.
    const bounds = mark.getBoundingClientRect();
    mark.style.setProperty(
      "--travel",
      (node.clientHeight - bounds.height) / 2 - bounds.top + "px",
    );
    node.dataset.intro = "";
    const actions = node.querySelector(".welcome-actions")!;
    const skip = () => {
      delete node.dataset.intro;
      actions.removeEventListener("animationend", skip);
      window.removeEventListener("keydown", skip);
      node.removeEventListener("pointerdown", skip);
    };
    actions.addEventListener("animationend", skip);
    window.addEventListener("keydown", skip);
    node.addEventListener("pointerdown", skip);
    return skip;
  }, [intro]);
  return root;
}

export function SetupStart({
  intro,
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
  intro: boolean;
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
  const root = useWelcome(intro);
  const [adding, add] = useState(false);
  const linux = !!(plan.defaultServer && plan.server);
  function useServer(host: string) {
    change({ ...plan, server: true, host, defaultServer: true });
    add(false);
  }
  return (
    <MotionConfig reducedMotion="user">
      <Tooltip.Provider>
        <main
          ref={root}
          aria-label="Logios setup"
          className="h-full overflow-y-auto px-4 sm:px-7"
        >
          <div className="mx-auto flex min-h-full flex-col max-w-[1080px]">
            <header className="welcome-utilities flex items-center py-4 gap-1">
              <Button
                size="md"
                className="mr-auto"
                variant="ghost"
                onClick={tutorial}
              >
                <BookOpen size={16} />
                Setup tour
              </Button>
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
              initial={intro ? false : "enter"}
              animate="center"
              variants={page}
              custom={-1}
              className="welcome-body m-auto w-full max-w-[600px] text-center pt-4 pb-8 sm:pb-16"
            >
              <Mark
                reveal
                size={70}
                className="welcome-mark mx-auto mb-5 max-sm:size-14"
              />
              <div className="welcome-title">
                <h1 className="text-3xl sm:text-[42px] leading-tight font-semibold tracking-[-0.045em]">
                  Welcome to Logios
                </h1>
                <p className="text-t2 text-balance mt-2 sm:text-lg">
                  Choose an assistant to set up your tools.
                </p>
              </div>
              <div className="welcome-target my-6 sm:my-8">
                <div className="flex items-center justify-center flex-wrap gap-y-2 gap-x-4">
                  <span id="machine-label" className="text-t2 text-sm">
                    Run new services on
                  </span>
                  <div
                    role="group"
                    aria-labelledby="machine-label"
                    className="inline-flex p-1 rounded-lg bg-card border border-line max-w-full"
                  >
                    {[false, true].map((server) => {
                      const Icon = server ? Server : Laptop;
                      const active = server === linux;
                      return (
                        <button
                          key={String(server)}
                          aria-label={server ? "Linux server" : "This Mac"}
                          aria-pressed={active}
                          onClick={() =>
                            server
                              ? plan.host && !linux
                                ? useServer(plan.host)
                                : add(true)
                              : change({ ...plan, defaultServer: false })
                          }
                          className="relative min-w-0 flex justify-center items-center gap-2 h-9 px-3 sm:px-4 text-sm text-t2 hover:text-t1 aria-pressed:text-t1 font-medium transition-colors"
                        >
                          {active && (
                            <motion.span
                              layoutId="setup-machine"
                              transition={spring.snappy}
                              className="absolute inset-0 rounded-md bg-fill-2"
                            />
                          )}
                          <Icon className="relative shrink-0" size={16} />
                          <span className="relative truncate max-w-36">
                            {server ? plan.host || "Linux server" : "This Mac"}
                          </span>
                          {server && (
                            <ChevronDown
                              className="relative shrink-0"
                              size={13}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {hosts.some((h) => h !== plan.host) && (
                  <div className="flex flex-wrap justify-center items-center gap-1 mt-2">
                    <span className="text-sm text-t2">Saved servers</span>
                    {hosts
                      .filter((h) => h !== plan.host)
                      .map((h) => (
                        <Button
                          key={h}
                          onClick={() => useServer(h)}
                          className="max-w-full"
                        >
                          <Server size={14} className="shrink-0" />
                          <span className="truncate">{h}</span>
                        </Button>
                      ))}
                  </div>
                )}
              </div>
              <div className="welcome-assistants grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
                <SetupProviders ai={ai} pick={assist} />
              </div>
              <div className="welcome-actions mt-5 flex flex-wrap items-center justify-center gap-1">
                <Button size="md" variant="ghost" onClick={manual}>
                  <SlidersHorizontal size={16} />
                  Set up manually
                </Button>
                <span
                  aria-hidden
                  className="hidden sm:block h-3.5 border-l border-line-2 mx-1"
                />
                <Machines welcome />
              </div>
              {error && (
                <p role="alert" className="mt-4 text-warn">
                  {error}
                </p>
              )}
            </motion.section>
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
