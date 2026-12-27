import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  LoaderCircle,
  PencilLine,
  Server,
  Laptop,
} from "lucide-react";
import { Button, Card, Sheet } from "@/ui";
import { ProviderIcon } from "@/ui/ProviderIcon";
import { defaultProvider, HermesSignIn, providerName } from "./HermesProvider";
import { icons } from "@/lib/services";
import { machineBridge, OpenStack } from "./Machines";
import type { AI } from "./Models";
import {
  prepare,
  resolveSetup,
  setupGoal,
  privateDraft,
  hasSetupSecret,
  setupTasks,
  type Plan,
  type Tool,
} from "./agentPlan";

export type SetupModel = AI["models"][number];
type MachineState =
  | "checking"
  | "installing"
  | "existing"
  | "existingHermes"
  | "running"
  | "resumable"
  | "uncertain";
export function assistantName(id: string) {
  return (
    (
      {
        chatgpt: "ChatGPT",
        hermes: "Hermes",
        local: "Ollama",
        compatible: "your model",
      } as Record<string, string>
    )[id.split(":")[0]] ?? "your model"
  );
}

export function SetupRun({
  model,
  routes,
  catalog,
  plan,
  change,
  assist,
  edit,
  saveDefaults,
}: {
  model: SetupModel;
  routes: AI["routes"];
  catalog: Tool[];
  plan: Plan;
  change: (p: Plan) => void;
  assist: () => void;
  edit: (id: string) => void;
  saveDefaults: (id: string, chat: boolean, mail: boolean) => Promise<void>;
}) {
  const [note, write] = useState("");
  const [open, show] = useState(false);
  const [draft, setDraft] = useState<Plan>();
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, warn] = useState("");
  const [chat, setChat] = useState(false);
  const [mail, setMail] = useState(false);
  const [progress, setProgress] = useState<Record<string, MachineState>>({});
  const [signingIn, setSigningIn] = useState(false);
  const [finished, finish] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const name = assistantName(model.id);
  const provider = model.id.split(":")[0].replace(/^local$/, "ollama");
  const Icon = icons[provider];
  const tasks = setupTasks(plan, catalog, model.id, routes);
  const prepared = prepare(draft ?? plan, catalog);
  const { selected, targets } = prepared;
  const needsInput = selected.filter(
    (t) =>
      !["mac", "ssh"].includes(t.method.value) &&
      !["model", "keep"].includes(tasks[t.id]),
  );
  const pending = targets.some(
    (t) =>
      !["running", "existing", "existingHermes"].includes(progress[t.target]),
  );
  const resume = targets.some((t) => progress[t.target] === "resumable");
  const uncertain = targets.some((t) => progress[t.target] === "uncertain");
  const bridge = machineBridge();
  const canApply =
    (pending && !!bridge) ||
    (chat && tasks.models === "model") ||
    (mail && tasks.email === "model");
  function close() {
    if (saving) return;
    request.current?.abort();
    show(false);
  }
  async function ask() {
    if (asking || saving) return;
    if (hasSetupSecret(note)) {
      show(true);
      warn(
        "Remove credentials from your instructions and enter them privately in the connection form.",
      );
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    show(true);
    setAsking(true);
    warn("");
    setDraft(undefined);
    setProgress({});
    finish(false);
    setChat(tasks.models === "model");
    setMail(false);
    try {
      const res = await fetch("/api/models/setup-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: model.id,
          tasks,
          note: setupGoal(note.trim()),
        }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "Couldn’t create a plan.");
      const next = privateDraft(resolveSetup(plan, tasks, data.actions), note);
      if (!prepare(next, catalog).valid)
        throw Error("Check the selected machine and services.");
      if (!controller.signal.aborted) setDraft(next);
    } catch (e) {
      if (!controller.signal.aborted)
        warn(
          e instanceof TypeError
            ? "Connection lost. Retry or continue manually."
            : (e as Error).message,
        );
    } finally {
      if (request.current === controller) setAsking(false);
    }
  }
  async function apply() {
    if (!draft || saving || !prepared.valid) return;
    setSaving(true);
    warn("");
    try {
      for (const { target, services } of targets) {
        if (
          !bridge ||
          ["running", "existing", "existingHermes"].includes(progress[target])
        )
          continue;
        const update = (state: MachineState) =>
          setProgress((prev) => ({ ...prev, [target]: state }));
        const remote = target === "ssh";
        const args = {
          target,
          value: remote ? draft.host : "",
          profiles: services.join(","),
          starter: draft.starter && services.includes("ai") ? "yes" : "no",
          split: remote && targets.length > 1 ? "yes" : "no",
        };
        let checkOnly = progress[target] === "uncertain";
        let retry = progress[target] === "resumable";
        update(retry ? "installing" : "checking");
        let installing = retry;
        try {
          let result = await bridge.postMessage({
            ...args,
            action: retry ? "aiResume" : checkOnly ? "aiStatus" : "aiPlan",
          });
          retry = result.resume === "yes";
          if (result.absent === "yes") checkOnly = false;
          if (result.error)
            throw Error(
              [result.error, result.details].filter(Boolean).join(" "),
            );
          if (result.state === "existing") {
            update(result.hermes === "yes" ? "existingHermes" : "existing");
            continue;
          }
          if (result.state === "ready" && !checkOnly) {
            installing = true;
            update("installing");
            result = await bridge.postMessage({ ...args, action: "aiInstall" });
            if (result.error === "Cancelled.") installing = false;
            if (result.error)
              throw Error(
                [result.error, result.details].filter(Boolean).join(" "),
              );
          }
          if (result.state !== "running")
            throw Error("Couldn’t verify this installation.");
          update("running");
        } catch (e) {
          if (retry) update("resumable");
          else if (installing || checkOnly) update("uncertain");
          else
            setProgress((prev) => {
              const next = { ...prev };
              delete next[target];
              return next;
            });
          throw e;
        }
      }
      const useChat = chat && tasks.models === "model",
        useMail = mail && tasks.email === "model";
      if (useChat || useMail) await saveDefaults(model.id, useChat, useMail);
      finish(true);
    } catch (e) {
      warn(
        e instanceof Error && !(e instanceof TypeError)
          ? e.message
          : "Couldn’t verify the result. Check the machine before continuing.",
      );
    } finally {
      setSaving(false);
    }
  }
  function useDraft(id?: string) {
    if (draft) change(draft);
    if (!finished && !Object.keys(progress).length) setDraft(undefined);
    close();
    if (id) edit(id);
  }
  return (
    <>
      <Card className="grid gap-3">
        <div className="flex items-center flex-wrap gap-3">
          <button
            className="min-w-0 flex gap-3 items-center text-left mr-auto"
            onClick={assist}
            aria-label="Change setup model"
          >
            {provider === "chatgpt" ? (
              <ProviderIcon
                provider="chatgpt"
                color="currentColor"
                className="size-5"
              />
            ) : (
              <Icon size={20} className="shrink-0" />
            )}
            <span className="min-w-0">
              <span className="block font-medium truncate">{model.label}</span>
              <span className="text-sm text-t2">Setup assistant</span>
            </span>
            <ChevronRight className="text-t2" size={15} />
          </button>
          <Button
            size="md"
            variant="solid"
            className="h-10 max-sm:w-full"
            onClick={draft ? () => show(true) : ask}
            disabled={asking}
          >
            {draft
              ? finished
                ? "View results"
                : "Review plan"
              : "Ask " + name + " to set up"}{" "}
            <ArrowRight size={15} />
          </Button>
        </div>
        {!draft && (
          <>
            <p className="text-sm text-t2">
              Sends tool names, setup choices and any instructions to your
              model. Review before installing. Fees or plan limits may apply.
            </p>
            <details>
              <summary className="flex items-center gap-2 text-sm text-t2 cursor-pointer">
                <PencilLine size={14} />
                Add instructions
              </summary>
              <textarea
                aria-label="Setup instructions"
                className="mt-2 border border-line rounded-lg w-full bg-bg p-3"
                rows={2}
                maxLength={600}
                placeholder="I already run Gitea. Leave out passwords and addresses."
                value={note}
                onChange={(e) => write(e.target.value)}
              />
            </details>
          </>
        )}
      </Card>
      <Sheet
        open={open}
        title={finished ? "Setup results" : "Review setup"}
        width={530}
        onOpenChange={(v) => {
          if (!v) close();
        }}
      >
        <div className="p-5 grid gap-4 grid-cols-1">
          {asking && (
            <p role="status" className="flex items-center gap-2">
              <LoaderCircle className="animate-spin" size={16} />
              Preparing your plan with {name}…
            </p>
          )}
          {draft && (
            <>
              {targets.map(({ target, services }) => {
                const remote = target === "ssh",
                  state = progress[target];
                const Machine = remote ? Server : Laptop;
                const list = selected
                  .filter((t) => t.method.value === target)
                  .map((t) => t.name);
                return (
                  <Card key={target} className="grid gap-3">
                    <h3 className="font-medium flex items-center gap-2">
                      <Machine size={17} className="shrink-0" />
                      <span className="break-all">
                        {remote ? draft.host : "Docker on this Mac"}
                      </span>
                    </h3>
                    <p>{list.join(" · ")}</p>
                    <p role="status" className="text-sm text-t2">
                      {state === "running"
                        ? "Dashboard running. Open it to finish account setup."
                        : state === "existing" || state === "existingHermes"
                          ? "An installation already exists. No tools were added."
                          : state === "installing"
                            ? "Installing tools…"
                            : state === "checking"
                              ? "Checking services…"
                              : state === "resumable"
                                ? "The saved services match your plan. Start them again below."
                                : state === "uncertain"
                                  ? "Use Check status below to see which services started."
                                  : bridge
                                    ? "Logios will check Docker and ask before installing."
                                    : "Use the manual install guide on the tools list."}
                    </p>
                    {services.includes("hermes") &&
                      state !== "existing" &&
                      ((state === "running" || state === "existingHermes") &&
                      !saving ? (
                        <HermesSignIn
                          host={draft.host}
                          onActivity={setSigningIn}
                          provider={draft.hermesProvider ?? defaultProvider}
                        />
                      ) : (
                        <p className="text-sm text-t2">
                          Hermes ·{" "}
                          {providerName(
                            draft.hermesProvider ?? defaultProvider,
                          )}
                          . Sign in on the server after installation.
                        </p>
                      ))}
                    {services.includes("ai") && (
                      <p className="text-sm text-t2">
                        Includes Hermes and Ollama.{" "}
                        {draft.starter
                          ? "Downloads both Qwen starter models (several GB)."
                          : "No model downloads."}
                      </p>
                    )}
                    {services.includes("automation") && (
                      <a
                        href="https://docs.n8n.io/sustainable-use-license/"
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm underline"
                      >
                        Check n8n terms
                      </a>
                    )}
                    {!saving &&
                      !signingIn &&
                      (state === "running" ||
                        state === "existing" ||
                        state === "existingHermes") && (
                        <OpenStack
                          host={draft.host}
                          local={!remote}
                          main={remote && draft.defaultServer}
                          close={close}
                        />
                      )}
                  </Card>
                );
              })}
              {(tasks.models === "model" || tasks.email === "model") && (
                <fieldset disabled={saving} className="grid gap-3 text-sm">
                  <legend className="mb-2 font-medium break-words">
                    Use {model.label} on this Mac
                  </legend>
                  {tasks.models === "model" && (
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="accent-white"
                        checked={chat}
                        onChange={(e) => setChat(e.target.checked)}
                      />
                      AI chat
                    </label>
                  )}
                  {tasks.email === "model" && (
                    <label className="flex gap-2 items-start">
                      <input
                        type="checkbox"
                        className="accent-white mt-1"
                        checked={mail}
                        onChange={(e) => setMail(e.target.checked)}
                      />
                      <span>
                        Mail summaries and drafts
                        <span className="block text-t2">
                          Shares email text with this model when you request a
                          summary or draft.
                        </span>
                      </span>
                    </label>
                  )}
                </fieldset>
              )}
              {selected
                .filter((t) => tasks[t.id] === "keep")
                .map((t) => (
                  <p
                    key={t.id}
                    className="flex items-center gap-2 text-sm text-t2"
                  >
                    <Check size={15} />
                    {t.name} · Keeping saved settings
                  </p>
                ))}
              {needsInput.length > 0 && (
                <div className="grid gap-2">
                  <h3 className="font-medium">Needs your input</h3>
                  <p className="text-sm text-t2">
                    Complete these steps privately on your Mac. Your assistant
                    won’t see passwords or keys.
                  </p>
                  <Card flush className="divide-y divide-line">
                    {needsInput.map((t) => (
                      <button
                        key={t.id}
                        disabled={saving}
                        className="flex w-full p-3 text-left gap-2 hover:bg-card-hover items-center"
                        onClick={() =>
                          useDraft(
                            t.id === "speech" && t.method.value === "local"
                              ? "writing"
                              : t.id,
                          )
                        }
                      >
                        {t.name}
                        <ChevronRight size={16} className="ml-auto" />
                      </button>
                    ))}
                  </Card>
                </div>
              )}
              {finished && (
                <p role="status" className="text-ok">
                  {Object.values(progress).some(
                    (state) =>
                      state === "existing" || state === "existingHermes",
                  )
                    ? "Existing installations were left unchanged."
                    : needsInput.length
                      ? "Approved changes applied. Finish the steps above."
                      : "Approved changes applied."}
                </p>
              )}
              {error && (
                <p role="alert" className="text-warn">
                  {error}
                </p>
              )}
              {canApply && (
                <Button
                  variant="solid"
                  size="md"
                  className="h-11"
                  disabled={saving}
                  onClick={apply}
                >
                  {saving
                    ? "Working…"
                    : resume
                      ? "Start saved services"
                      : uncertain
                        ? "Check status"
                        : pending && bridge
                          ? "Approve and set up"
                          : "Save AI defaults"}
                </Button>
              )}
              <Button
                size="md"
                className="h-10"
                disabled={saving}
                onClick={() => useDraft()}
              >
                {finished ? "Done" : "Edit setup"}
              </Button>
            </>
          )}
          {!draft && error && (
            <>
              <p role="alert" className="text-warn">
                {error}
              </p>
              <Button size="md" onClick={ask}>
                Try again
              </Button>
              <Button size="md" onClick={close}>
                Continue manually
              </Button>
            </>
          )}
        </div>
      </Sheet>
    </>
  );
}
