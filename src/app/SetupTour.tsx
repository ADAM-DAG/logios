import { useEffect, useRef, useState } from "react";
import { motion, MotionConfig } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Mail,
  MessageCircle,
  Mic,
  Pin,
  Plug,
  SpellCheck,
} from "lucide-react";
import { Button, Card, Kbd, Mark, Wordmark } from "@/ui";
import { page } from "@/lib/motion";
import { guideTitles, isGuide, type ServerStage } from "./ServerGuide";
import { AgentSetup } from "./AgentSetup";
import { agentSteps, type AgentStep, type Plan } from "./agentPlan";
import type { IntegrationItem } from "./Integration";
import { pinNote } from "@/features/home/pinNote";

export type TourStart = AgentStep | "note";
type Step = AgentStep | "note" | "writing" | "connect";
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
const stepLabels: Record<AgentStep, string> = {
  machines: "Machines",
  ai: "AI tools",
  plugins: "Plugins",
  configure: "Details",
  review: "Review",
};
const titles = {
  machines: "Where will your tools run?",
  ai: "What would you like AI to help with?",
  plugins: "Choose your plugins",
  configure: "Choose how each tool runs",
  review: "Review your setup",
  note: "Pin your first note",
  writing: "Write in any app",
  connect: "What would you like to connect?",
};

export function SetupTour({
  start,
  assist,
  items,
  plan,
  change,
  open,
  finish,
  busy,
  error,
}: {
  start: TourStart;
  assist: (step: AgentStep) => void;
  items: IntegrationItem[];
  plan: Plan;
  change: (plan: Plan) => void;
  open: (id?: string, fromReview?: boolean) => void;
  finish: () => void;
  busy: boolean;
  error: string;
}) {
  const [step, setStep] = useState<Step>(start);
  const [serverStage, setServerStage] = useState<ServerStage>(
    plan.host ? "ssh" : "choose",
  );
  const guide =
    step === "machines" && plan.server && isGuide(serverStage)
      ? serverStage
      : null;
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
  }, [step, serverStage]);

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
            "mx-auto flex min-h-full max-w-[960px] flex-col " +
            (agent ? "py-5" : "py-6 sm:py-8")
          }
        >
          <header className="flex items-center justify-between gap-3">
            {step === "machines" ? (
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
                  setStep(lesson > 0 ? steps[lesson - 1] : "machines")
                }
              >
                <ArrowLeft size={16} /> Back
              </Button>
            )}
            {agent && (
              <nav
                aria-label="Setup progress"
                className="hidden md:flex items-center gap-2"
              >
                {agentSteps.map((id, i) => (
                  <div key={id} className="flex items-center gap-2">
                    {i > 0 && <span className="w-4 border-t border-line-2" />}
                    <button
                      disabled={i >= lesson}
                      aria-current={i === lesson ? "step" : undefined}
                      onClick={() => setStep(id)}
                      className={
                        "inline-flex gap-1.5 items-center text-sm py-1 " +
                        (i === lesson
                          ? "font-medium text-t1"
                          : "text-t2 enabled:hover:text-t1")
                      }
                    >
                      <span
                        className={
                          "flex items-center justify-center size-5 rounded-full text-xs " +
                          (i === lesson
                            ? "bg-white text-black"
                            : "border border-line-2")
                        }
                      >
                        {i < lesson ? <Check size={12} /> : i + 1}
                      </span>
                      {stepLabels[id]}
                    </button>
                  </div>
                ))}
              </nav>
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
              "mx-auto my-auto grid grid-cols-1 w-full " +
              (agent
                ? (step === "plugins" || step === "review"
                    ? "gap-4 py-4 "
                    : "gap-5 py-7 ") +
                  (step === "configure" ? "max-w-[720px]" : "")
                : "max-w-[520px] py-9 sm:py-12 gap-5")
            }
          >
            {!guide && lesson >= 0 && (
              <div
                className={
                  "flex items-center gap-3 text-sm text-t2 " +
                  (agent ? "md:hidden" : "")
                }
              >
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
              className="text-2xl sm:text-3xl font-semibold tracking-tight focus-visible:outline-none"
            >
              {guide
                ? guideTitles[guide]
                : step === "machines" && plan.server && serverStage !== "choose"
                  ? serverStage === "tailscale"
                    ? "Connect over Tailscale"
                    : "Connect your Linux server"
                  : titles[step]}
            </h1>
            {agent && (
              <AgentSetup
                serverStage={serverStage}
                setServerStage={setServerStage}
                items={items}
                step={agent}
                assist={() => assist(agent)}
                go={setStep}
                tutorial={() => setStep("note")}
                plan={plan}
                change={change}
                open={(id) => open(id, step === "review")}
              />
            )}
            {agent &&
              agent !== "review" &&
              (!plan.server || agent !== "machines") && (
                <details key={agent} className="text-sm text-t2">
                  <summary className="cursor-pointer">
                    Get help from my AI agent
                  </summary>
                  <AgentTask step={agent} />
                </details>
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

const prompts = {
  machines:
    "Help me choose where to run Logios. Compare this Mac with Linux and check what I can reuse.",
  ai: "Help me choose AI tools for Logios. Cover local and hosted models, privacy and costs for chat, email, dictation and proofreading separately.",
  plugins:
    "Help me choose Logios plugins. Ask what I use and what needs setting up from scratch. Explain read-only access.",
  configure:
    "Review my choice of machines for Logios, resource needs, costs and licenses. Explain the separate Docker dashboards.",
};
function AgentTask({ step }: { step: keyof typeof prompts }) {
  const [copy, setCopy] = useState<"idle" | "manual" | "done">("idle");
  const task =
    prompts[step] +
    " Ask one question at a time. Give advice only. Do not access machines, make changes or ask for secrets.";
  return (
    <div className="grid gap-2 mt-3">
      <p>{prompts[step]}</p>
      <Button
        className="justify-self-start"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(task);
            setCopy("done");
          } catch {
            setCopy("manual");
          }
        }}
      >
        {copy === "done" ? "Task copied" : "Copy task for my agent"}
      </Button>
      {copy === "manual" && (
        <textarea
          readOnly
          autoFocus
          onFocus={(e) => e.target.select()}
          rows={4}
          aria-label="Agent task"
          className="rounded-md p-3 bg-fill text-t1"
          value={task}
        />
      )}
    </div>
  );
}
