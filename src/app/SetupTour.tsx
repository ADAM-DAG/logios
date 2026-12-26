import { useEffect, useRef, useState } from "react";
import { motion, MotionConfig } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  ChevronRight,
  Mail,
  MessageCircle,
  Mic,
  Pin,
  Plug,
  Settings,
  SpellCheck,
} from "lucide-react";
import { Button, Card, Kbd, Mark, Wordmark } from "@/ui";
import { page } from "@/lib/motion";
import { AgentSetup } from "./AgentSetup";
import { agentSteps, type AgentStep, type Plan } from "./agentPlan";
import type { IntegrationItem } from "./Integration";
import { pinNote } from "@/features/home/pinNote";

export type TourStart = "welcome" | "agent";
type Step = TourStart | AgentStep | "note" | "writing" | "connect";
const lessons: Step[] = ["note", "writing", "connect"];
const topics = [
  {
    id: "models",
    title: "AI chat",
    detail: "Choose a provider and test a reply.",
    icon: MessageCircle,
  },
  {
    id: "writing",
    title: "Mac writing tools",
    detail: "Choose how to dictate and proofread.",
    icon: SpellCheck,
  },
  {
    id: "mail",
    title: "Mail",
    detail: "Connect a read-only inbox first.",
    icon: Mail,
  },
  {
    id: "custom",
    title: "Custom plugin",
    detail: "Add a shortcut, health check or JSON card.",
    icon: Plug,
  },
];
const titles = {
  welcome: "Welcome to Logios",
  agent: "What would you like to use?",
  configure: "How should your tools run?",
  review: "Review your setup",
  note: "Pin your first note",
  writing: "Write in any app",
  connect: "What would you like to connect?",
};

export function SetupTour({
  start,
  items,
  plan,
  change,
  open,
  finish,
  busy,
  error,
}: {
  start: TourStart;
  items: IntegrationItem[];
  plan: Plan;
  change: (plan: Plan) => void;
  open: (id?: string) => void;
  finish: () => void;
  busy: boolean;
  error: string;
}) {
  const [step, setStep] = useState<Step>(start);
  const [draft, setDraft] = useState("");
  const [pinned, setPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLElement>(null);
  const agent = agentSteps.find((s) => s === step);
  const steps: readonly Step[] = agent ? agentSteps : lessons;
  const lesson = steps.indexOf(step);
  const blocked = busy || saving;
  useEffect(() => {
    scroll.current?.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, [step]);

  async function pin() {
    if (blocked || !draft.trim() || pinned) return;
    setSaving(true);
    setIssue("");
    try {
      await pinNote(draft);
      setPinned(true);
    } catch {
      setIssue("Couldn’t save your note. Try again or skip this step.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <main
        ref={scroll}
        className="h-full overflow-y-auto px-5 scroll-pb-20"
        aria-label="Logios setup"
      >
        <div
          className={
            "mx-auto flex min-h-full max-w-[920px] flex-col " +
            (agent ? "py-4" : "py-6 sm:py-8")
          }
        >
          <header className="flex items-center justify-between gap-3">
            {step === "welcome" ? (
              <div className="flex items-center gap-2 font-semibold text-lg">
                <Mark size={22} />
                <Wordmark />
              </div>
            ) : (
              <Button
                variant="ghost"
                size="md"
                disabled={blocked}
                onClick={() =>
                  setStep(lesson > 0 ? steps[lesson - 1] : "welcome")
                }
              >
                <ArrowLeft size={16} /> Back
              </Button>
            )}
            {step !== "connect" && (
              <Button
                variant="ghost"
                size="md"
                disabled={blocked}
                onClick={finish}
              >
                Skip setup <ArrowRight size={15} />
              </Button>
            )}
          </header>
          <motion.section
            key={step}
            initial="enter"
            animate="center"
            variants={page}
            custom={1}
            className={
              "mx-auto my-auto grid w-full " +
              (step === "agent"
                ? "pt-4 gap-4"
                : agent
                  ? "max-w-[640px] py-4 gap-4"
                  : "max-w-[520px] py-9 sm:py-12 gap-5")
            }
          >
            {step === "welcome" && (
              <div className="mb-1 flex justify-center">
                <Mark size={76} />
              </div>
            )}
            {lesson >= 0 && (
              <div className="flex items-center gap-3 text-sm text-t2">
                Step {lesson + 1} of {steps.length}
                <div className="flex flex-1 gap-1.5" aria-hidden>
                  {steps.map((s, i) => (
                    <div
                      key={s}
                      className={
                        "h-1 flex-1 rounded-full " +
                        (i <= lesson ? "bg-t1" : "bg-fill-2")
                      }
                    />
                  ))}
                </div>
              </div>
            )}
            <h1
              ref={title}
              tabIndex={-1}
              className={
                "text-2xl sm:text-3xl font-semibold tracking-tight focus-visible:outline-none " +
                (step === "welcome" ? "text-center" : "")
              }
            >
              {titles[step]}
            </h1>
            {step === "welcome" && (
              <>
                <p className="mx-auto max-w-[400px] text-center text-lg text-t2">
                  Keep notes, use writing tools and connect your services in one
                  place. How would you like to start?
                </p>
                <div className="mt-3 grid gap-3">
                  {(
                    [
                      [
                        "agent",
                        Bot,
                        "Set up with my AI agent",
                        "Choose your tools and make a plan for your agent.",
                      ],
                      [
                        "note",
                        BookOpen,
                        "Walk me through it",
                        "Try Logios in three steps. No accounts needed.",
                      ],
                    ] as const
                  ).map(([id, Icon, label, detail]) => (
                    <motion.button
                      key={id}
                      type="button"
                      disabled={blocked}
                      whileTap={{ scale: 0.985 }}
                      onClick={() => setStep(id)}
                      className={
                        "flex items-center gap-4 rounded-xl px-5 py-5 text-left transition-colors " +
                        (id === "agent"
                          ? "bg-white text-black hover:bg-white/90"
                          : "border border-line-2 bg-card hover:bg-card-hover")
                      }
                    >
                      <Icon className="shrink-0" size={26} strokeWidth={1.7} />
                      <span className="flex-1">
                        <span className="block text-lg font-semibold">
                          {label}
                        </span>
                        <span
                          className={
                            "mt-0.5 block " +
                            (id === "agent" ? "text-black/70" : "text-t2")
                          }
                        >
                          {detail}
                        </span>
                      </span>
                      <ChevronRight className="shrink-0" size={19} />
                    </motion.button>
                  ))}
                </div>
                <button
                  className="justify-self-center py-2 text-t2 hover:text-t1"
                  onClick={() => open()}
                >
                  <Settings size={15} className="mr-2 inline" />
                  Go straight to settings
                </button>
              </>
            )}
            {agent && (
              <AgentSetup
                items={items}
                step={agent}
                go={setStep}
                plan={plan}
                change={change}
                open={open}
              />
            )}
            {step === "note" && (
              <>
                <p className="text-lg text-t2">
                  Type a reminder and pin it to Home. You can add another from
                  Quick note or remove it in Settings → Home widgets.
                </p>
                <Card className="grid gap-3">
                  <label htmlFor="first-note" className="font-medium">
                    Quick note
                  </label>
                  <textarea
                    id="first-note"
                    rows={3}
                    maxLength={300}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    className="w-full resize-y rounded-md bg-bg p-3 text-lg border border-line focus:border-line-2"
                    placeholder="What do you want to remember?"
                    disabled={blocked || pinned}
                  />
                  {issue && (
                    <p role="alert" className="text-warn">
                      {issue}
                    </p>
                  )}
                  {pinned ? (
                    <p role="status" className="flex items-center gap-2">
                      <Check size={17} /> Pinned to Home
                    </p>
                  ) : (
                    <Button
                      size="md"
                      variant="solid"
                      className="h-10 justify-self-end"
                      disabled={blocked || !draft.trim()}
                      onClick={pin}
                    >
                      <Pin size={16} /> {saving ? "Pinning…" : "Pin to Home"}
                    </Button>
                  )}
                </Card>
                <Button
                  size="md"
                  variant={pinned ? "solid" : "ghost"}
                  disabled={blocked}
                  className="h-11"
                  onClick={() => setStep("writing")}
                >
                  {pinned ? "Next" : "Skip this step"} <ArrowRight size={16} />
                </Button>
              </>
            )}
            {step === "writing" && (
              <>
                <p className="text-lg text-t2">
                  Try these shortcuts in Notes. You can also use the Logios icon
                  in your Mac menu bar.
                </p>
                <Card flush className="divide-y divide-line">
                  {(
                    [
                      [
                        Mic,
                        "Dictate",
                        "⌃ ⇧ Space",
                        "With Whisper installed or a speech service connected, press Control-Shift-Space to start and again to finish. Allow microphone access when asked.",
                      ],
                      [
                        SpellCheck,
                        "Proofread",
                        "⌃ ⌘ G",
                        "Select a sentence and press Control-Command-G. Typo Bouncer uses Apple Intelligence by default. Allow Accessibility if asked, then retry.",
                      ],
                    ] as const
                  ).map(([Icon, name, key, text]) => (
                    <div className="p-5" key={name}>
                      <div className="mb-2 flex items-center gap-2 font-medium">
                        <Icon size={18} /> {name}{" "}
                        <Kbd className="ml-auto h-6! px-2! text-sm! text-t1!">
                          {key}
                        </Kbd>
                      </div>
                      <p className="text-t2">{text}</p>
                    </div>
                  ))}
                </Card>
                <Button
                  size="md"
                  variant="solid"
                  className="h-11"
                  onClick={() => setStep("connect")}
                >
                  Next <ArrowRight size={16} />
                </Button>
              </>
            )}
            {step === "connect" && (
              <>
                <p className="text-lg text-t2">
                  Choose a feature to open its settings, or go straight to Home.
                  You can always return using the gear icon.
                </p>
                <Card flush className="divide-y divide-line overflow-hidden">
                  {topics.map(({ id, title, detail, icon: Icon }) => (
                    <button
                      className="flex w-full items-center gap-3 p-4 text-left hover:bg-card-hover"
                      key={id}
                      onClick={() => open(id)}
                    >
                      <Icon size={20} className="shrink-0 text-t2" />
                      <span className="flex-1">
                        <span className="block font-medium">{title}</span>
                        <span className="block text-t2">{detail}</span>
                      </span>
                      <ChevronRight size={16} className="text-t2" />
                    </button>
                  ))}
                </Card>
                <Button
                  size="md"
                  variant="solid"
                  disabled={blocked}
                  className="h-11"
                  onClick={finish}
                >
                  Open dashboard <ArrowRight size={16} />
                </Button>
              </>
            )}
            {error && (
              <p role="alert" className="text-warn">
                {error}
              </p>
            )}
          </motion.section>
        </div>
      </main>
    </MotionConfig>
  );
}
