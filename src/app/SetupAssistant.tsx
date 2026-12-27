import { useState, useRef, useEffect, type ReactNode } from "react";
import { motion, MotionConfig } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { page } from "@/lib/motion";
import { macApp } from "@/lib/services";
import { SetupActions, type SetupEditor } from "./SetupActions";
import { Button, Card } from "@/ui";
import { SetupProviders, setupModels } from "./SetupProviders";
import { ServerInstall } from "./ServerInstall";
import { ChatGPTPlan } from "./ChatGPTPlan";
import type { AI } from "./Models";
import {
  prepare,
  privateDraft,
  hasSetupSecret,
  suggestedPlan,
  type Plan,
  type Tool,
} from "./agentPlan";
import { AgentAdvice } from "./SetupBrief";

const samples = [
  "Set up Gmail",
  "Connect Hostinger Mail",
  "Add multiple Hostinger inboxes",
  "Two inboxes with AI summaries",
  "Chat and dictation",
  "Track tasks and pull requests",
];

export function SetupAssistant({
  ai,
  initialProvider,
  initialGoal,
  quickSetup,
  initialModel,
  editor,
  done,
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
  initialGoal?: string;
  quickSetup?: { times: string[] };
  initialModel?: string;
  editor: SetupEditor;
  done: () => void;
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
  const [changeProvider, showProviders] = useState(
    !quickSetup || !initialModel,
  );
  const [model, select] = useState(initialModel ?? "");
  // Only public feature names go into a suggested request. Private service
  // labels, addresses and account data never leave the dashboard.
  const [goal, edit] = useState(() => {
    if (!quickSetup || initialGoal) return initialGoal ?? "";
    const missing = (id: string) =>
      catalog.some((t) => t.id === id && !t.configured);
    const needs = [
      ai.routes.chat === "off" && "AI chat",
      missing("mail") && "an inbox",
      ai.routes.mail === "off" && "mail summaries and reply drafts",
      missing("enkrio") && "Enkrio tasks",
      missing("github") && "GitHub pull requests",
      missing("speech") && "dictation",
      missing("kuma") && "uptime monitoring",
    ]
      .filter((item): item is string => !!item)
      .slice(0, 3);
    return needs.length
      ? "Help me set up " + new Intl.ListFormat("en").format(needs) + "."
      : "";
  });
  const [confirmed, confirm] = useState(false);
  const [issue, warn] = useState("");
  const [busy, wait] = useState(false);
  const [chat, setChat] = useState(false);
  const [mail, setMail] = useState(false);
  const [draft, preview] = useState<Plan>();
  const [defaultsSaved, saved] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const models = setupModels(ai, provider);
  const selected = model
    ? models.find((m) => m.id === model)
    : models.length === 1
      ? models[0]
      : undefined;
  const externalHermes = provider === "hermes" && !ai.bundledHermes;
  const ready = !!selected && !!goal.trim() && (!externalHermes || confirmed);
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
        // Keep the remaining connections and private draft values available.
        if (!macApp) {
          setMail(false);
          setChat(false);
          saved(true);
          warn("");
          wait(false);
          return;
        }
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
    if (hasSetupSecret(goal)) {
      warn(
        "Remove credentials from your request. Enter them only in the private connection form.",
      );
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    wait(true);
    saved(false);
    setMail(false);
    setChat(false);
    warn("");
    try {
      const features = await request(
        goal.trim(),
        selected.id,
        controller.signal,
      );
      if (!controller.signal.aborted) {
        const next = suggestedPlan(plan, catalog, features, selected.id);
        if (!macApp) {
          delete next.choices.writing;
          if (next.choices.speech) next.choices.speech = "existing";
        }
        if (!prepare(next, catalog).selected.length)
          throw Error("No matching services here. Try a different goal.");
        preview(privateDraft(next, goal));
      }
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
      <main
        aria-label="Logios setup"
        className="h-full overflow-y-auto px-4 sm:px-7"
      >
        <div className="max-w-[1080px] min-h-full mx-auto flex flex-col py-4">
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
          <motion.section
            variants={page}
            custom={1}
            initial="enter"
            animate="center"
            className="m-auto w-full max-w-[600px] py-6 sm:pb-16"
          >
            <h1
              className="text-center text-2xl sm:text-3xl font-semibold tracking-tight mb-6 focus-visible:outline-none"
              tabIndex={-1}
              autoFocus
            >
              Set up with AI
            </h1>
            {plan.defaultServer && plan.host && (
              <p className="text-center mb-5 text-t2 break-all">
                New services on {plan.host}
              </p>
            )}
            <div className="grid gap-4 grid-cols-1">
              {quickSetup && !draft && !initialGoal && (
                <section className="grid gap-2">
                  <h2 className="text-sm text-t2">
                    Suggested for your dashboard
                  </h2>
                  <SetupActions
                    draft={plan}
                    catalog={catalog}
                    ai={ai}
                    busy={busy}
                    editor={editor}
                    quick={quickSetup}
                  />
                </section>
              )}
              {(changeProvider || !models.length) && (
                <div
                  role="group"
                  aria-label="Setup assistant"
                  className={
                    provider
                      ? "flex rounded-lg p-1 bg-card border border-line"
                      : "grid grid-cols-1 sm:grid-cols-2 gap-3"
                  }
                >
                  <SetupProviders
                    ai={ai}
                    selected={provider}
                    busy={busy}
                    pick={(id) => {
                      if (provider === id) return;
                      pick(id);
                      select("");
                      confirm(false);
                      preview(undefined);
                      warn("");
                    }}
                  />
                </div>
              )}
              {provider && (
                <motion.div
                  key={provider + !!draft}
                  variants={page}
                  custom={1}
                  initial={
                    provider === initialProvider && !draft ? false : "enter"
                  }
                  animate="center"
                  className="min-w-0 grid gap-4"
                >
                  {draft ? (
                    <>
                      <h2 className="text-xl font-medium tracking-tight">
                        Your draft setup
                      </h2>
                      <SetupActions
                        draft={draft}
                        catalog={catalog}
                        editor={editor}
                        ai={ai}
                        busy={busy}
                      />
                      {(offerChat || offerMail) && selected && (
                        <fieldset
                          disabled={busy}
                          className="grid gap-2 text-sm"
                        >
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
                                  Shares message text with this model. Turn on
                                  automatic sorting and drafts separately in
                                  Mail → Inbox automation.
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
                      {defaultsSaved && (
                        <p role="status" className="text-sm text-ok">
                          AI defaults saved
                        </p>
                      )}
                      <div className="flex gap-2 flex-wrap">
                        {!macApp && defaultsSaved && (
                          <Button
                            size="md"
                            className="h-10"
                            variant="solid"
                            onClick={back}
                          >
                            Finish setup
                          </Button>
                        )}
                        {(macApp || chat || mail) && (
                          <Button
                            size="md"
                            variant="solid"
                            className="h-10"
                            disabled={busy}
                            onClick={approve}
                          >
                            {macApp
                              ? chat || mail
                                ? "Save AI defaults and review"
                                : "Review and edit"
                              : "Save AI defaults"}{" "}
                            <ArrowRight size={15} />
                          </Button>
                        )}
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
                        {macApp && !chat && !mail && (
                          <Button size="md" variant="ghost" onClick={done}>
                            Done
                          </Button>
                        )}
                      </div>
                    </>
                  ) : !models.length ? (
                    <>
                      {provider === "chatgpt" && ai.plan ? (
                        <Card flush className="overflow-hidden">
                          <h2 className="text-lg font-medium px-4 pt-4 pb-3 border-b border-line">
                            Where do you want to use ChatGPT?
                          </h2>
                          <div
                            className={
                              "flex " +
                              (plan.defaultServer
                                ? "flex-col-reverse"
                                : "flex-col")
                            }
                          >
                            <ChatGPTPlan
                              setup={macApp}
                              account={ai.plan}
                              refresh={refresh}
                            />
                            {macApp && (
                              <>
                                <div className="border-t border-line" />
                                <ServerInstall
                                  name="ChatGPT"
                                  chatGPT
                                  host={plan.server ? plan.host : ""}
                                  disabled={busy}
                                  existing={() => pick("hermes")}
                                />
                              </>
                            )}
                          </div>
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
                      <div className="grid gap-2">
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="setup-model"
                            className="text-sm text-t2"
                          >
                            Setup model
                          </label>
                          {!changeProvider && (
                            <Button
                              variant="ghost"
                              onClick={() => showProviders(true)}
                            >
                              Change provider
                            </Button>
                          )}
                        </div>
                        <select
                          id="setup-model"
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
                      </div>
                      {macApp && provider === "chatgpt" && (
                        <ServerInstall
                          name="ChatGPT"
                          chatGPT
                          host={plan.server ? plan.host : ""}
                          disabled={busy}
                          existing={() => pick("hermes")}
                        />
                      )}
                      {provider === "hermes" && !externalHermes && (
                        <p className="text-sm text-t2">
                          Ask Hermes about your inboxes in chat. It can sort
                          mail and save drafts. Only you can send or delete.
                        </p>
                      )}
                      {externalHermes && (
                        <label className="flex gap-2 items-start text-sm text-warn">
                          <input
                            type="checkbox"
                            className="mt-1 accent-white"
                            checked={confirmed}
                            disabled={busy}
                            onChange={(e) => confirm(e.target.checked)}
                          />
                          I’ve disabled tools on this external Hermes profile.
                          Logios can sort and draft safely without giving the
                          gateway direct mail access.
                        </label>
                      )}
                      <label className="grid gap-2 text-base font-medium">
                        What should I set up?
                        <textarea
                          rows={3}
                          maxLength={600}
                          disabled={busy}
                          value={goal}
                          onChange={(e) => edit(e.target.value)}
                          className="min-w-0 w-full bg-card border border-line-2 rounded-xl text-base p-3 font-normal"
                          placeholder="Set up Gmail, draft replies and track my GitHub pull requests…"
                        />
                      </label>
                      {!quickSetup && (
                        <div className="flex gap-2 flex-wrap">
                          {samples
                            .filter((s) => macApp || !s.includes("dictation"))
                            .map((s) => (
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
                      )}
                      <p className="text-sm text-t2">
                        Only your request and the Logios feature list go to this
                        model. Leave out passwords, keys and private details.
                        Review changes before saving.
                      </p>
                      {issue && (
                        <p role="alert" className="text-sm text-warn">
                          {issue}
                        </p>
                      )}
                      <Button
                        size="md"
                        className="h-11"
                        variant="solid"
                        disabled={!ready || busy}
                        onClick={ask}
                      >
                        {busy ? "Preparing setup…" : "Create setup plan"}
                        <ArrowRight size={16} />
                      </Button>
                      {macApp && (
                        <>
                          <Button
                            size="md"
                            className="h-11"
                            variant="soft"
                            disabled={
                              !selected ||
                              busy ||
                              (externalHermes && !confirmed)
                            }
                            onClick={() => selected && useModel(selected.id)}
                          >
                            {reviewing ? "Continue to setup" : "Choose tools"}{" "}
                            <ArrowRight size={16} />
                          </Button>
                          <p className="text-sm text-t2">
                            Or pick services yourself and ask your model to plan
                            the setup.
                          </p>
                        </>
                      )}
                    </>
                  )}
                </motion.div>
              )}
              {macApp && <AgentAdvice />}
            </div>
          </motion.section>
        </div>
      </main>
    </MotionConfig>
  );
}
