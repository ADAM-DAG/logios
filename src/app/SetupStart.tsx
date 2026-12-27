import { MacSettingsLink } from "./MacSettingsLink";
import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  Laptop,
  Server,
  Settings,
  SlidersHorizontal,
} from "lucide-react";
import { motion, MotionConfig } from "motion/react";
import { Tooltip } from "radix-ui";
import { page } from "@/lib/motion";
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
  const [choosing, choose] = useState(plan.defaultServer === undefined);
  function useServer(host: string) {
    choose(false);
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
                  {choosing
                    ? "Where do you want to run your services?"
                    : linux
                      ? "Choose an assistant for your server."
                      : "Choose an assistant for this Mac."}
                </p>
              </div>
              <div className="welcome-target my-6">
                {choosing ? (
                  <div
                    className="grid gap-3 text-left"
                    role="group"
                    aria-label="Where to run Logios"
                  >
                    {[
                      {
                        title: "Linux server",
                        icon: Server,
                        detail:
                          "Set up services that stay available when your Mac sleeps.",
                        action: () => add(true),
                      },
                      {
                        title: "This Mac",
                        icon: Laptop,
                        detail:
                          "Keep your dashboard here while this Mac is awake.",
                        action: () => {
                          const usesServer = Object.values(plan.choices).some(
                            (method) => method === "ssh" || method === "auto",
                          );
                          change({
                            ...plan,
                            ...(!usesServer && { server: false, host: "" }),
                            defaultServer: false,
                          });
                          choose(false);
                        },
                      },
                    ].map(({ title, icon: Icon, detail, action }) => (
                      <button
                        key={title}
                        aria-label={title}
                        onClick={action}
                        className="flex items-center gap-4 rounded-xl bg-card border border-line p-5 text-left hover:bg-card-hover hover:border-line-2 transition-colors"
                      >
                        <Icon size={24} className="shrink-0" />
                        <span className="flex-1">
                          <span className="block font-medium text-lg">
                            {title}
                          </span>
                          <span className="block text-t2 mt-1 text-balance">
                            {detail}
                          </span>
                        </span>
                        <ChevronRight className="text-t2 shrink-0" size={18} />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center justify-center gap-2 text-sm text-t2">
                    {linux ? <Server size={16} /> : <Laptop size={16} />}
                    <span className="truncate">
                      {linux
                        ? plan.host + " · Managed from this Mac"
                        : "This Mac"}
                    </span>
                    <Button variant="ghost" onClick={() => choose(true)}>
                      Change machine
                    </Button>
                  </div>
                )}
                {hosts.some((h) => choosing || h !== plan.host) && (
                  <div className="flex flex-wrap justify-center items-center gap-1 mt-2">
                    <span className="text-sm text-t2">Saved servers</span>
                    {hosts
                      .filter((h) => choosing || h !== plan.host)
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
              {!choosing && (
                <div className="welcome-assistants grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
                  <SetupProviders ai={ai} pick={assist} />
                </div>
              )}
              <div className="welcome-actions mt-5 flex flex-wrap items-center justify-center gap-1">
                {!choosing && (
                  <>
                    <Button size="md" variant="ghost" onClick={manual}>
                      <SlidersHorizontal size={16} />
                      Set up manually
                    </Button>
                    <span
                      aria-hidden
                      className="hidden sm:block h-3.5 border-l border-line-2 mx-1"
                    />
                  </>
                )}
                <Machines welcome />
                <MacSettingsLink />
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
