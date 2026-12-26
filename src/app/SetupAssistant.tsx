import { useState, useRef, useEffect, type ReactNode } from "react";
import { motion, MotionConfig } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { page } from "@/lib/motion";
import { icons } from "@/lib/services";
import { Button, Card } from "@/ui";
import { ProviderIcon } from "@/ui/ProviderIcon";
import { ChatGPTPlan } from "./ChatGPTPlan";
import type { AI } from "./Models";
import { prepare, suggestedPlan, type Plan, type Tool } from "./agentPlan";
import { AgentAdvice } from "./SetupBrief";
import { SetupArt } from "./SetupArt";

export const setupProviders = [
  ["chatgpt", "ChatGPT", "Sign in with your ChatGPT plan"],
  ["hermes", "Hermes", "Connect or install your agent"],
  ["ollama", "Ollama", "Use a local model"],
  ["compatible", "Other provider", "LM Studio or a compatible API"],
];
const samples = [
  "Two inboxes with AI summaries",
  "Chat and dictation",
  "Track tasks and pull requests",
];

export function SetupAssistant({
  ai,
  initialProvider,
  reviewing,
  useModel,
  catalog,
  plan,
  back,
  manual,
  connect,
  refresh,
  request,
  accept,
  apply,
}: {
  ai: AI;
  initialProvider: string;
  reviewing: boolean;
  useModel: (id: string) => void;
  catalog: Tool[];
  plan: Plan;
  back: () => void;
  manual: () => void;
  connect: (provider: string) => ReactNode;
  refresh: () => void;
  request: (goal: string, id: string, signal: AbortSignal) => Promise<string[]>;
  accept: (draft: Plan, model: string) => void;
  apply: (id: string, chat: boolean, mail: boolean) => Promise<void>;
}) {
  const [provider, pick] = useState(initialProvider);
  const [model, select] = useState("");
  const [goal, edit] = useState("");
  const [confirmed, confirm] = useState(false);
  const [issue, warn] = useState("");
  const [busy, wait] = useState(false);
  const [chat, setChat] = useState(false);
  const [mail, setMail] = useState(false);
  const [draft, preview] = useState<Plan>();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const available = (id: string) =>
    ai.models.filter(
      (m) =>
        !(ai.needsStarter && m.id === "hermes") &&
        m.id.split(":")[0] === (id === "ollama" ? "local" : id),
    );
  const models = available(provider);
  const selected = model
    ? models.find((m) => m.id === model)
    : models.length === 1
      ? models[0]
      : undefined;
  const ready =
    !!selected && !!goal.trim() && (provider !== "hermes" || confirmed);
  const sameProvider = (task?: string) => task === provider;
  const offerChat =
    draft && sameProvider(draft.choices.models) && ai.routes.chat === "off";
  const offerMail =
    draft && sameProvider(draft.choices.email) && ai.routes.mail === "off";
  async function approve() {
    if (!selected || !draft || busy) return;
    if (chat || mail) {
      wait(true);
      try {
        await apply(selected.id, !!offerChat && chat, !!offerMail && mail);
      } catch (e) {
        warn((e as Error).message);
        wait(false);
        return;
      }
    }
    accept(draft, selected.id);
  }
  async function ask() {
    if (!selected || !ready || busy) return;
    const controller = new AbortController();
    pending.current = controller;
    wait(true);
    setMail(false);
    setChat(false);
    warn("");
    try {
      const features = await request(
        goal.trim(),
        selected.id,
        controller.signal,
      );
      if (!controller.signal.aborted)
        preview(suggestedPlan(plan, catalog, features, selected.id));
    } catch (e) {
      if (!controller.signal.aborted)
        warn(
          e instanceof TypeError
            ? "Connection lost. Retry or continue manually."
            : (e as Error).message,
        );
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  return (
    <MotionConfig reducedMotion="user">
      <main aria-label="Logios setup" className="h-full overflow-y-auto px-5">
        <div className="max-w-[920px] min-h-full mx-auto flex flex-col py-5">
          <header className="flex items-center justify-between">
            <Button
              disabled={!!draft && busy}
              size="md"
              variant="ghost"
              onClick={back}
            >
              <ArrowLeft size={16} />
              Back
            </Button>
            <Button
              disabled={!!draft && busy}
              size="md"
              variant="ghost"
              onClick={manual}
            >
              <SlidersHorizontal size={16} />
              Set up manually
            </Button>
          </header>
          <section className="my-auto py-7">
            <h1
              className="text-3xl font-semibold tracking-tight mb-6"
              tabIndex={-1}
              autoFocus
            >
              Set up with AI
            </h1>
            {plan.defaultServer && plan.host && (
              <p className="mb-5 text-t2 break-all">
                New services on {plan.host} · Assistant on this Mac
              </p>
            )}
            <div className="grid gap-5 md:gap-8 md:grid-cols-[minmax(0,0.84fr)_minmax(0,1.16fr)] items-start">
              <div className="grid gap-2">
                {setupProviders
                  .filter(([id]) => id !== "chatgpt" || ai.plan)
                  .map(([id, name, detail]) => {
                    const Icon = icons[id];
                    const count = available(id).length;
                    return (
                      <button
                        key={id}
                        disabled={busy}
                        aria-pressed={provider === id}
                        aria-label={name}
                        onClick={() => {
                          if (provider === id) return;
                          pick(id);
                          select("");
                          confirm(false);
                          preview(undefined);
                          warn("");
                        }}
                        className={
                          "rounded-xl flex items-center text-left gap-3 px-4 py-3.5 border " +
                          (provider === id
                            ? "border-t1 bg-raise-3"
                            : "border-line bg-card hover:bg-card-hover")
                        }
                      >
                        {id === "chatgpt" ? (
                          <ProviderIcon
                            provider={id}
                            color="currentColor"
                            className="size-5"
                          />
                        ) : (
                          <Icon size={20} strokeWidth={1.7} />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="font-medium block">{name}</span>
                          <span className="block text-t2 text-sm">
                            {count
                              ? count +
                                (count === 1
                                  ? " model available"
                                  : " models available")
                              : detail}
                          </span>
                        </span>
                        {provider === id ? (
                          <Check size={17} />
                        ) : (
                          <ChevronRight size={16} className="text-t2" />
                        )}
                      </button>
                    );
                  })}
                <AgentAdvice />
              </div>
              <motion.div
                key={provider + !!draft}
                variants={page}
                custom={1}
                initial="enter"
                animate="center"
                className="min-w-0 grid gap-4"
              >
                {!provider ? (
                  <Card className="flex flex-col items-center justify-center text-center gap-3 min-h-[300px]">
                    <SetupArt scene="check" />
                    <h2 className="text-xl font-medium tracking-tight">
                      Choose a model to help you
                    </h2>
                    <p className="text-t2 text-sm max-w-[300px]">
                      Tell it what you need. Review its suggestions before
                      connecting anything else.
                    </p>
                  </Card>
                ) : draft ? (
                  <>
                    <h2 className="text-xl font-medium tracking-tight">
                      Your draft setup
                    </h2>
                    <Card flush className="divide-y divide-line">
                      {prepare(draft, catalog).selected.map((t) => (
                        <div
                          key={t.id}
                          className="px-4 py-3 flex justify-between gap-2 flex-wrap"
                        >
                          <span>{t.name}</span>
                          <span className="text-t2 text-sm">
                            {t.method.label}
                          </span>
                        </div>
                      ))}
                    </Card>
                    {(offerChat || offerMail) && selected && (
                      <fieldset disabled={busy} className="grid gap-2 text-sm">
                        <legend className="mb-2 font-medium [overflow-wrap:anywhere]">
                          Use {selected.label} for
                        </legend>
                        {offerChat && (
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              className="accent-white"
                              checked={chat}
                              onChange={(e) => setChat(e.target.checked)}
                            />
                            Chat
                          </label>
                        )}
                        {offerMail && (
                          <label className="flex items-start gap-2">
                            <input
                              type="checkbox"
                              className="mt-1 accent-white"
                              checked={mail}
                              onChange={(e) => setMail(e.target.checked)}
                            />
                            <span>
                              Mail summaries and drafts
                              <span className="block text-t2">
                                Sends email text when you request a summary or
                                draft.
                              </span>
                            </span>
                          </label>
                        )}
                      </fieldset>
                    )}
                    {issue && (
                      <p role="alert" className="text-sm text-warn">
                        {issue}
                      </p>
                    )}
                    <div className="flex gap-2 flex-wrap">
                      <Button
                        size="md"
                        variant="solid"
                        className="h-10"
                        disabled={busy}
                        onClick={approve}
                      >
                        {chat || mail
                          ? "Save AI defaults and review"
                          : "Review and edit"}{" "}
                        <ArrowRight size={15} />
                      </Button>
                      <Button
                        size="md"
                        className="h-10"
                        disabled={busy}
                        onClick={() => {
                          preview(undefined);
                          warn("");
                        }}
                      >
                        Revise goal
                      </Button>
                    </div>
                  </>
                ) : !models.length ? (
                  <>
                    {provider === "chatgpt" && ai.plan ? (
                      <Card className="grid gap-4">
                        <h2 className="text-lg font-medium">Connect ChatGPT</h2>
                        <ChatGPTPlan
                          prepareSignIn={initialProvider === "chatgpt"}
                          account={ai.plan}
                          refresh={refresh}
                        />
                      </Card>
                    ) : (
                      connect(provider)
                    )}
                    <Button
                      variant="ghost"
                      className="justify-self-start"
                      onClick={refresh}
                    >
                      <RefreshCw size={14} />
                      Check for models
                    </Button>
                  </>
                ) : (
                  <>
                    <label className="text-sm text-t2 grid gap-2">
                      Setup model
                      <select
                        className="text-t1 bg-card p-3 border border-line-2 rounded-lg min-w-0 w-full"
                        value={selected?.id ?? ""}
                        disabled={busy}
                        onChange={(e) => {
                          select(e.target.value);
                          confirm(false);
                          warn("");
                        }}
                      >
                        <option value="" disabled>
                          Choose a model
                        </option>
                        {models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    {provider === "hermes" && (
                      <label className="flex gap-2 items-start text-sm text-warn">
                        <input
                          type="checkbox"
                          className="mt-1 accent-white"
                          checked={confirmed}
                          disabled={busy}
                          onChange={(e) => confirm(e.target.checked)}
                        />
                        I’ve disabled tools on this Hermes profile. A gateway
                        with tools can take actions.
                      </label>
                    )}
                    <Button
                      size="md"
                      className="h-11"
                      variant="solid"
                      disabled={
                        !selected ||
                        busy ||
                        (provider === "hermes" && !confirmed)
                      }
                      onClick={() => selected && useModel(selected.id)}
                    >
                      {reviewing ? "Continue to setup" : "Choose tools"}{" "}
                      <ArrowRight size={16} />
                    </Button>
                    <p className="text-sm text-t2">
                      Pick the services you want. Your assistant can plan the
                      installation and Logios will run the steps you approve.
                    </p>
                    <label className="grid gap-2 text-base font-medium mt-2 border-t border-line pt-4">
                      Or describe what you need
                      <textarea
                        rows={3}
                        maxLength={600}
                        disabled={busy}
                        value={goal}
                        onChange={(e) => edit(e.target.value)}
                        className="min-w-0 w-full bg-card border border-line-2 rounded-xl text-base p-3 font-normal"
                        placeholder="Describe your goals. Leave out keys, addresses and private details."
                      />
                    </label>
                    <div className="flex gap-2 flex-wrap">
                      {samples.map((s) => (
                        <Button
                          disabled={busy}
                          className="whitespace-normal h-auto py-2"
                          key={s}
                          onClick={() => edit(s)}
                        >
                          {s}
                        </Button>
                      ))}
                    </div>
                    <p className="text-sm text-t2">
                      Sends your goal and a list of Logios features to this
                      model. Provider fees or plan limits may apply.
                    </p>
                    {issue && (
                      <p role="alert" className="text-sm text-warn">
                        {issue}
                      </p>
                    )}
                    <Button
                      size="md"
                      className="h-11"
                      disabled={!ready || busy}
                      onClick={ask}
                    >
                      {busy ? "Asking model…" : "Suggest setup"}
                      <ArrowRight size={16} />
                    </Button>
                  </>
                )}
              </motion.div>
            </div>
          </section>
        </div>
      </main>
    </MotionConfig>
  );
}
