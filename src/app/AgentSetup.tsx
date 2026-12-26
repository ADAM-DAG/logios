import { useRef, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  BookOpen,
  SlidersHorizontal,
  Check,
  Copy,
  Laptop,
  MessageCircle,
  Plug,
  Server,
  Settings,
  SpellCheck,
  Cable,
} from "lucide-react";
import { Button, Card } from "@/ui";
import { icons } from "@/lib/services";
import type { IntegrationItem } from "./Integration";
import { isGuide, type ServerStage } from "./ServerGuide";
import { ServerSetup } from "./ServerSetup";
import { Example, MachineMap } from "./SetupExamples";
import {
  aiTools,
  chooseTool,
  effectiveChoices,
  groups,
  instructions,
  setupCommands,
  prepare,
  tools,
  validHost,
  withoutServer,
  type AgentStep,
  type Plan,
  type Tool,
} from "./agentPlan";

const symbols: typeof icons = {
  ...icons,
  models: MessageCircle,
  email: icons.mail,
  writing: SpellCheck,
};

function Choice({
  icon: Icon,
  name,
  detail,
  active,
  select,
  compact = false,
}: {
  icon: typeof Plug;
  name: string;
  detail: string;
  active: boolean;
  select: () => void;
  compact?: boolean;
}) {
  return (
    <motion.button
      type="button"
      aria-pressed={active}
      aria-label={name}
      whileTap={{ scale: 0.985 }}
      onClick={select}
      className={
        "flex items-center text-left gap-3 transition-colors " +
        (compact
          ? "w-full px-3 py-2 hover:bg-card-hover " + (active ? "bg-fill" : "")
          : "px-4 py-4 rounded-xl border " +
            (active
              ? "border-t1 bg-raise-3"
              : "border-line-2 bg-card hover:bg-card-hover"))
      }
    >
      <Icon className="shrink-0" size={compact ? 18 : 22} strokeWidth={1.7} />
      <span className="flex-1 min-w-0 [overflow-wrap:anywhere]">
        <span className={"block font-medium " + (compact ? "" : "text-lg")}>
          {name}
        </span>
        <span className={"block text-t2 " + (compact ? "text-sm" : "mt-0.5")}>
          {detail}
        </span>
      </span>
      <span
        aria-hidden
        className={
          "grid place-items-center size-[18px] rounded-full shrink-0 " +
          (active ? "bg-white text-black" : "border border-t3")
        }
      >
        {active && <Check size={13} strokeWidth={3} />}
      </span>
    </motion.button>
  );
}

function Next({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      className="h-11 px-5 max-sm:w-full"
      variant="solid"
      size="md"
      disabled={disabled}
      onClick={onClick}
    >
      {label}
      <ArrowRight size={16} />
    </Button>
  );
}

export function AgentSetup({
  serverStage,
  setServerStage,
  items,
  step,
  go,
  plan,
  change,
  open,
  tutorial,
}: {
  serverStage: ServerStage;
  setServerStage: (stage: ServerStage) => void;
  items: IntegrationItem[];
  step: AgentStep;
  go: (step: AgentStep) => void;
  plan: Plan;
  change: (plan: Plan) => void;
  open: (id?: string) => void;
  tutorial: () => void;
}) {
  const [canPlan, setCanPlan] = useState(true);
  const catalog = tools(items);
  const prepared = prepare(plan, catalog);
  const chosen = effectiveChoices(plan);
  const { selected, targets, remote, ai, valid } = prepared;
  const [sample, show] = useState(
    aiTools.find((id) => plan.choices[id]) ?? "models",
  );
  function choose(id: string, value?: string) {
    change(chooseTool(plan, catalog, id, value));
  }
  function option(tool: Tool) {
    const { id, name, detail, methods } = tool;
    const active = !!chosen[id];

    return (
      <Choice
        key={id}
        icon={symbols[id] ?? Plug}
        name={name}
        detail={detail}
        active={active}
        compact
        select={() => choose(id, active ? undefined : methods[0].value)}
      />
    );
  }

  if (step === "machines") {
    const guided = plan.server && isGuide(serverStage);
    const invalid = plan.server && (!canPlan || !validHost(plan.host));
    return (
      <>
        <div
          className={
            guided
              ? "grid gap-5 md:gap-x-10 md:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] md:grid-rows-[auto_1fr]"
              : "grid md:grid-cols-2 gap-5 md:content-start"
          }
        >
          {!guided && (
            <div className="grid content-start gap-3">
              <Choice
                icon={Laptop}
                name="This Mac"
                detail="Run tools locally or connect services you already use."
                active={!plan.server}
                select={() => {
                  setCanPlan(true);
                  setServerStage("choose");
                  change(withoutServer(plan, catalog));
                }}
              />
              <Choice
                icon={Server}
                name="Mac + Linux server"
                detail="Run dictation, AI models or plugins on your server."
                active={plan.server}
                select={() => change({ ...plan, server: true })}
              />
            </div>
          )}
          {plan.server ? (
            <ServerSetup
              stage={serverStage}
              setStage={setServerStage}
              host={plan.host}
              update={(host) => change({ ...plan, host })}
              ready={setCanPlan}
            />
          ) : (
            <MachineMap server={false} host="" />
          )}
        </div>
        {(!plan.server || canPlan) && (
          <div className="grid sm:grid-cols-2 sm:items-center gap-4 pt-2">
            <Button
              variant="solid"
              size="md"
              className="h-12 text-base"
              disabled={invalid}
              onClick={() => go("ai")}
            >
              <SlidersHorizontal size={19} />
              Set up manually
              <ArrowRight size={16} />
            </Button>
            <p className="text-t2">
              Choose tools and review each step. No account or AI agent
              required.
            </p>
          </div>
        )}
        {!guided && (
          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-5 pt-4 border-t border-line">
            <Button variant="ghost" size="md" onClick={tutorial}>
              <BookOpen size={16} />
              Walk me through it
            </Button>
            <Button variant="ghost" size="md" onClick={() => open("models")}>
              <MessageCircle size={16} />
              AI defaults
            </Button>
            <Button variant="ghost" size="md" onClick={() => open()}>
              <Settings size={16} />
              Settings
            </Button>
          </div>
        )}
      </>
    );
  }

  if (step === "ai")
    return (
      <>
        <div className="grid md:grid-cols-[1.2fr_1fr] gap-5">
          <div className="grid content-start gap-3">
            {catalog
              .filter((t) => aiTools.includes(t.id))
              .map(({ id, name, detail, methods }) => {
                const Icon = symbols[id];
                const value = chosen[id] ?? "";
                return (
                  <div
                    key={id}
                    className={
                      "grid min-w-0 items-center gap-2 rounded-xl border p-3.5 sm:grid-cols-[1fr_auto] " +
                      (value
                        ? "border-line-2 bg-raise-3"
                        : "border-line bg-card")
                    }
                  >
                    <button
                      className="flex items-center gap-3 text-left"
                      aria-label={name}
                      aria-pressed={!!value}
                      onClick={() => {
                        show(id);
                        choose(id, value ? undefined : methods[0].value);
                      }}
                    >
                      <Icon size={20} strokeWidth={1.7} className="shrink-0" />
                      <span>
                        <span className="block font-medium text-lg">
                          {name}
                        </span>
                        <span className="block text-t2 text-sm">
                          {id === "speech" && plan.server
                            ? "Transcribe on your Mac or server."
                            : detail}
                        </span>
                      </span>
                    </button>
                    <select
                      aria-label={name + " preference"}
                      value={value}
                      onFocus={() => show(id)}
                      onChange={(event) => {
                        show(id);
                        choose(id, event.target.value);
                      }}
                      className="min-w-0 w-full sm:w-44 rounded-md border border-line-2 bg-bg text-t1 px-2 py-2 text-sm"
                    >
                      <option value="">Skip</option>
                      {methods
                        .filter((m) =>
                          m.value === "ssh"
                            ? plan.server
                            : m.value !== "mac" || m.value === value,
                        )
                        .map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.value === "ssh" ? "Install on Linux" : m.label}
                          </option>
                        ))}
                    </select>
                  </div>
                );
              })}
          </div>
          <Example id={sample} speech={chosen.speech} host={plan.host} />
        </div>
        {chosen.email === "hermes" && (
          <p className="text-warn">
            Use a trusted Hermes profile with tools disabled for email.
          </p>
        )}
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <span className="text-t2 min-w-0 [overflow-wrap:anywhere]">
            {plan.server ? "This Mac + " + plan.host : "This Mac"}
          </span>
          <Next label="Choose plugins" onClick={() => go("plugins")} />
        </div>
      </>
    );

  if (step === "plugins") {
    const plugins = catalog.filter((t) => !aiTools.includes(t.id));
    const total = plugins.filter((t) => chosen[t.id]).length;
    return (
      <>
        {chosen.email && (
          <p className="text-t2">
            Deselecting Mail also removes Email AI from this plan.
          </p>
        )}
        <div className="grid md:grid-cols-2 gap-x-6 gap-y-4">
          {[
            ...groups,
            {
              title: "Other tools",
              ids: plugins
                .filter((t) => !groups.some((g) => g.ids.includes(t.id)))
                .map((t) => t.id),
            },
          ].map((group) => {
            const rows = plugins.filter((t) => group.ids.includes(t.id));
            return (
              rows.length > 0 && (
                <section key={group.title}>
                  <h2 className="font-medium mb-2">{group.title}</h2>
                  <Card flush className="divide-y divide-line overflow-hidden">
                    {rows.map(option)}
                  </Card>
                </section>
              )
            );
          })}
        </div>
        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 py-3 bg-bg border-t border-line">
          <span className="text-t2" role="status">
            {selected.length
              ? total + (total === 1 ? " plugin" : " plugins")
              : "Select a plugin or go back to choose an AI tool."}
          </span>
          <Next
            label={
              total || !selected.length
                ? "Set up tools"
                : "Continue without plugins"
            }
            disabled={!selected.length}
            onClick={() => go("configure")}
          />
        </div>
      </>
    );
  }

  if (step === "configure")
    return (
      <>
        <Card flush className="divide-y divide-line">
          {selected.map(({ id, name, method, methods }) => {
            const Icon = symbols[id] ?? Plug;
            const choices = methods.filter(
              (m) => m.value !== "ssh" || plan.server,
            );
            return (
              <div
                key={id}
                className="flex flex-col sm:flex-row sm:items-center gap-2 px-4 py-3"
              >
                <span className="flex gap-2 items-center flex-1 font-medium">
                  <Icon size={17} className="text-t2" />
                  {name}
                </span>
                {choices.length > 1 ? (
                  <select
                    aria-label={name}
                    value={method.value}
                    onChange={(e) => choose(id, e.target.value)}
                    className="w-full max-w-full min-w-0 sm:w-72 rounded-md border border-line-2 bg-raise px-2 py-2"
                  >
                    {choices.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {value === "ssh" && plan.host.length < 27
                          ? "Install on " + plan.host
                          : label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-t2">{method.label}</span>
                )}
              </div>
            );
          })}
        </Card>
        {chosen.email && (
          <p className={chosen.email === "hermes" ? "text-warn" : "text-t2"}>
            {chosen.email === "hermes"
              ? "Use a trusted Hermes profile with tools disabled for email."
              : "The selected AI receives email text when you request a summary or draft."}
          </p>
        )}
        {plan.server && !remote && (
          <span className="text-t2 [overflow-wrap:anywhere]">
            No installs planned on {plan.host}.
          </span>
        )}
        {targets.length > 0 && (
          <p className="text-t2">
            Each Docker host has a separate dashboard. Bundled AI and speech
            work there. For the Mac menu, choose a reachable existing service or
            local Whisper.
          </p>
        )}
        {ai && (
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 accent-white"
              checked={plan.starter}
              onChange={(e) => change({ ...plan, starter: e.target.checked })}
            />
            <span>
              Download both Qwen starter models
              <span className="block text-t2">
                Ollama and Hermes install together. The optional models take
                several GB.
              </span>
            </span>
          </label>
        )}
        <div className="flex justify-end">
          <Next
            label="Review plan"
            disabled={!valid}
            onClick={() => go("review")}
          />
        </div>
      </>
    );

  return <Review plan={plan} prepared={prepared} open={open} />;
}

function Review({
  plan,
  prepared,
  open,
}: {
  plan: Plan;
  prepared: ReturnType<typeof prepare>;
  open: (id?: string) => void;
}) {
  const { selected, valid, ai, remote } = prepared;
  const [copy, setCopy] = useState<"idle" | "manual" | "copied">("idle");
  const field = useRef<HTMLTextAreaElement>(null);
  const preview = useRef<HTMLDetailsElement>(null);
  const prompt = instructions(plan, prepared, location.port);
  async function copyPlan() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopy("copied");
    } catch {
      if (preview.current) preview.current.open = true;
      field.current?.focus();
      field.current?.select();
      setCopy("manual");
    }
  }
  const linked = [plan.choices.models, plan.choices.email];
  const openModels =
    plan.choices.models ||
    plan.choices.email ||
    plan.choices.writing === "chatgpt";
  const connections = selected.filter(
    (t) => !["mac", "ssh", "local", "apple"].includes(t.method.value),
  );
  const sections = [
    {
      label: "This Mac",
      Icon: Laptop,
      rows: selected.filter((t) =>
        ["mac", "local", "apple"].includes(t.method.value),
      ),
    },
    {
      label: plan.host,
      Icon: Server,
      rows: selected.filter((t) => t.method.value === "ssh"),
    },
    {
      label: "Connections",
      Icon: Cable,
      rows: connections.filter(
        (t) => t.method.value !== "existing" || !linked.includes(t.id),
      ),
    },
  ];
  return (
    <>
      <p className="text-lg text-t2">
        Review your choices before installing or connecting anything.
      </p>
      <div className="grid gap-4">
        {sections
          .filter((s) => s.rows.length)
          .map(({ label, Icon, rows }) => (
            <section
              key={
                Icon === Server
                  ? "server"
                  : Icon === Laptop
                    ? "mac"
                    : "connections"
              }
            >
              <h2 className="mb-2 flex gap-2 items-center font-medium [overflow-wrap:anywhere]">
                <Icon size={17} className="shrink-0" />
                {label}
              </h2>
              <Card flush className="divide-y divide-line">
                {rows.map(({ id, name, method }) => (
                  <div
                    key={id}
                    className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-4 py-2.5"
                  >
                    <span className="font-medium">{name}</span>
                    <span className="text-t2">
                      {method.value === "mac" || method.value === "ssh"
                        ? "Install with Docker"
                        : method.label +
                          (["models", "email"].includes(id) &&
                          connections.some((t) => t.id === method.value)
                            ? " · Existing"
                            : "")}
                    </span>
                  </div>
                ))}
              </Card>
            </section>
          ))}
      </div>
      {ai && (
        <p className="text-t2">
          {"Ollama and Hermes install together " +
            (plan.starter
              ? "with both Qwen starter models."
              : "without starter models.")}
        </p>
      )}
      {plan.choices.email === "hermes" && (
        <p className="text-warn">
          For email, disable tools on the Hermes profile.
        </p>
      )}
      <ManualSteps plan={plan} prepared={prepared} open={open} />
      <details>
        <summary className="cursor-pointer text-t2 hover:text-t1">
          Get help from my AI agent
        </summary>
        <div className="grid gap-3 pt-3">
          <details ref={preview}>
            <summary className="cursor-pointer text-t2 hover:text-t1">
              See full instructions
            </summary>
            <textarea
              readOnly
              aria-label="Agent instructions"
              ref={field}
              rows={8}
              value={prompt}
              className="mt-3 w-full rounded-md border border-line-2 p-3 text-t2 bg-card"
            />
          </details>
          <div className="grid gap-3">
            <Button
              className="h-12"
              variant="solid"
              size="md"
              disabled={!valid}
              onClick={copyPlan}
            >
              {copy === "copied" ? <Check size={17} /> : <Copy size={17} />}
              <span aria-live="polite">
                {copy === "copied" ? "Plan copied" : "Copy setup plan"}
              </span>
            </Button>
            <p role="status" className="text-t2 text-center text-sm">
              {copy === "manual"
                ? "Press ⌘C to copy the selected instructions."
                : copy === "copied"
                  ? "Paste into your agent with ⌘V. Keep passwords and keys in Logios."
                  : [
                      "Copying makes no changes.",
                      remote && prepared.cards.length
                        ? "The plan includes your server address and local port."
                        : remote
                          ? "The plan includes your server address."
                          : prepared.cards.length
                            ? "The plan includes the local port for plugin checks."
                            : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
            </p>
          </div>
        </div>
      </details>
      <div>
        <Button
          size="md"
          variant="solid"
          className="h-11 w-full"
          onClick={() =>
            open(
              openModels
                ? "models"
                : selected.length === 1 && !prepared.targets.length
                  ? selected[0].id
                  : undefined,
            )
          }
        >
          {openModels ? "Open AI defaults" : "Open settings"}{" "}
          <ArrowRight size={16} />
        </Button>
      </div>
    </>
  );
}

function ManualSteps({
  plan,
  prepared,
  open,
}: {
  plan: Plan;
  prepared: ReturnType<typeof prepare>;
  open: (id?: string) => void;
}) {
  const commands = setupCommands(plan, prepared);
  const choices = effectiveChoices(plan);
  const connections = prepared.selected.filter(
    ({ id, method }) =>
      method.value === "existing" || id === "mail" || id === "custom",
  );
  return (
    <Card className="grid gap-3 text-t2 [overflow-wrap:anywhere]">
      <h2 className="font-medium text-t1">Manual setup</h2>
      {commands.length > 0 &&
        choices.n8n &&
        ["mac", "ssh"].includes(choices.n8n) && (
          <p className="text-warn">
            Review the separate n8n terms in LICENSES.md before approving
            automation.
          </p>
        )}
      {commands.length > 0 && (
        <>
          <p>
            Install only on the machines below. Each stack needs Docker with
            Compose and its own disk space. Read LICENSES.md before installing.
            Keep existing services running by choosing Use existing service in
            Details.
          </p>
          <details>
            <summary className="cursor-pointer text-t1">
              Prepare the installer on this Mac
            </summary>
            <ol className="mt-2 list-decimal pl-5 space-y-2">
              <li>
                In Finder, right-click Logios.app and choose Show Package
                Contents. Open Contents → Resources.
              </li>
              <li>
                Copy Logios-Setup.zip to a new private folder outside the app.
                Double-click the copy to extract it.
              </li>
              <li>
                In Terminal, type <code>cd </code> followed by a space. Drag in
                the folder containing logios.py and press Return. Check{" "}
                <code>python3 --version</code> for Python 3.9 or later on each
                machine.
              </li>
            </ol>
            <p className="mt-2">
              Run each command separately on this Mac. The word “agent” names
              the installer command. It uses no AI.
            </p>
          </details>
          {commands.map(({ host, check, install, status, connect }) => (
            <details key={check}>
              <summary className="cursor-pointer text-t1">
                Docker setup · {host}
              </summary>
              <ol className="mt-2 list-decimal pl-5 space-y-3">
                <li>
                  Check the plan first. Stop if it reports issues, an existing
                  installation or unexpected ports. Check free space on the
                  Docker disk.
                  <code className="block select-all text-t1">{check}</code>
                </li>
                <li>
                  Only if the plan succeeded and you approve the downloads and
                  changes, install.
                  <code className="block select-all text-t1">{install}</code>
                </li>
                <li>
                  Check for running and up. If a check fails, resolve the issue
                  and repeat the plan before retrying.
                  <code className="block select-all text-t1">{status}</code>
                </li>
                <li>
                  Open this stack privately. Keep Terminal open for SSH. Claim
                  new accounts and test services in that dashboard.
                  <code className="block select-all text-t1">{connect}</code>
                </li>
              </ol>
            </details>
          ))}
          <p>
            Docker settings stay separate. Bundled models and speech work in
            that dashboard. They don’t automatically connect to this Mac.
          </p>
        </>
      )}
      {!!connections.length && (
        <>
          <p>
            Open each connection in Settings. Enter the trusted address and any
            credentials privately, then test and save. Choose Resume setup to
            return here.
          </p>
          <div className="flex flex-wrap gap-2">
            {connections.map(({ id, name }) => (
              <Button key={id} onClick={() => open(id)}>
                {name}
                <ArrowRight size={14} />
              </Button>
            ))}
          </div>
        </>
      )}
      {(choices.models || choices.email || choices.writing === "chatgpt") && (
        <p>
          In AI defaults, select a model for each task you want and save.
          {choices.models && " Test chat with a sample."}
          {choices.email &&
            " Email AI sends message text to the selected provider."}
          {Object.values(choices).includes("chatgpt") &&
            " Connect your ChatGPT plan first. Requests go to OpenAI and count toward your plan."}
        </p>
      )}
      {choices.speech === "existing" && (
        <p>
          After saving Dictation, choose Dashboard dictation service in the Mac
          menu. Verify the address before sending a sample recording.
        </p>
      )}
      {choices.speech === "local" && (
        <p>
          Install whisper-cli and place the multilingual ggml-small.bin in
          ~/.cache/whisper. Choose Mac only in the Dictation menu and try a
          short recording.
        </p>
      )}
      {choices.writing === "provider" && (
        <p>
          Connect Ollama or an OpenAI-compatible service in Settings first.
          Hermes is unavailable for proofreading.
        </p>
      )}
      {choices.writing && (
        <p>
          Choose Writing Model in the Mac menu. Verify the destination before
          proofreading a sample with ⌃ ⌘ G.
        </p>
      )}
    </Card>
  );
}
