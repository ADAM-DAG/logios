import { useRef, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  Bell,
  Bot,
  X,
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
import { type ServerStage } from "./ServerGuide";
import { PlanTarget } from "./StackPanel";
import { Machines } from "./Machines";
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
  withoutServer,
  type AgentStep,
  type Plan,
  type Tool,
} from "./agentPlan";

const symbols: typeof icons = {
  ...icons,
  models: MessageCircle,
  email: icons.mail,
  notifications: Bell,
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
  assist,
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
  assist: () => void;
}) {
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
    const guided = plan.server && serverStage !== "choose";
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
              planTools={() => go("ai")}
              useExisting={() => {
                setServerStage("choose");
                change(withoutServer(plan, catalog));
                go("ai");
              }}
            />
          ) : (
            <MachineMap server={false} host="" />
          )}
        </div>
        {!guided && !plan.server && (
          <div className="grid sm:grid-cols-2 sm:items-center gap-3 sm:gap-5">
            <Button
              variant="solid"
              size="md"
              className="h-12 text-base"
              onClick={() => go("ai")}
            >
              <SlidersHorizontal size={19} />
              Set up manually
              <ArrowRight size={16} />
            </Button>
            <Button className="h-12 text-base" size="md" onClick={assist}>
              <Bot size={19} /> Set up with AI <ArrowRight size={16} />
            </Button>
          </div>
        )}
        {!guided && (
          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-5 pt-4 border-t border-line">
            <Button variant="ghost" size="md" onClick={tutorial}>
              <BookOpen size={16} />
              Walk me through it
            </Button>
            <Machines welcome />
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
        {selected
          .filter((t) => ["hermes", "ollama", "compatible"].includes(t.id))
          .map((t) => (
            <div
              key={t.id}
              className="flex items-center justify-between gap-2 flex-wrap"
            >
              <span className="font-medium">{t.name}</span>
              <select
                className="text-sm rounded-md px-2 py-2 bg-raise border border-line-2 max-w-full"
                aria-label={t.name + " setup"}
                value={t.method.value}
                onChange={(e) => choose(t.id, e.target.value)}
              >
                {t.methods
                  .filter((m) => m.value !== "ssh" || plan.server)
                  .map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
              </select>
            </div>
          ))}
        {chosen.email === "hermes" && (
          <p className="text-warn">
            Use a trusted Hermes profile with tools disabled for email.
          </p>
        )}
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <span className="text-t2 min-w-0 [overflow-wrap:anywhere]">
            {plan.server ? "This Mac + " + plan.host : "This Mac"}
          </span>
          <Button size="md" onClick={assist}>
            <Bot size={17} /> Set up with AI
          </Button>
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

  if (step === "configure") {
    const movable = selected.filter(
      (t) =>
        !t.ready &&
        t.methods.some((m) => m.value === "mac") &&
        ["mac", "ssh", "setup"].includes(t.method.value),
    );
    function move(target: "mac" | "ssh") {
      const choices = { ...plan.choices };
      for (const tool of movable) choices[tool.id] = target;
      change({ ...plan, choices });
    }
    return (
      <>
        {plan.server && movable.length > 1 && (
          <div className="flex flex-wrap gap-2 items-center">
            <span className="mr-auto text-t2">Run new tools on</span>
            <Button
              size="md"
              aria-pressed={movable.every((t) => t.method.value === "mac")}
              variant={
                movable.every((t) => t.method.value === "mac")
                  ? "solid"
                  : "soft"
              }
              onClick={() => move("mac")}
            >
              <Laptop size={16} />
              This Mac
            </Button>
            <Button
              size="md"
              aria-pressed={movable.every((t) => t.method.value === "ssh")}
              variant={
                movable.every((t) => t.method.value === "ssh")
                  ? "solid"
                  : "soft"
              }
              onClick={() => move("ssh")}
            >
              <Server size={16} />
              Linux server
            </Button>
          </div>
        )}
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
                  <Button
                    variant="ghost"
                    className="ml-auto sm:order-first sm:ml-0"
                    aria-label={"Remove " + name}
                    onClick={() => choose(id)}
                  >
                    <X size={15} />
                  </Button>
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
            Open each dashboard in Logios. Mac shortcuts use local tools or
            connected providers.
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
        {!selected.length && (
          <p role="status" className="text-t2">
            Choose a plugin or go back to AI tools.
          </p>
        )}
        <div className="flex justify-between gap-2 flex-wrap">
          <Button size="md" onClick={() => go("plugins")}>
            Edit plugins
          </Button>
          <Next
            label="Review plan"
            disabled={!valid}
            onClick={() => go("review")}
          />
        </div>
      </>
    );
  }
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
      rows: connections,
    },
  ];
  return (
    <>
      <div className="grid gap-6 md:grid-cols-2 items-start">
        <div className="grid gap-4 min-w-0">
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
                          ? "Docker"
                          : method.label}
                      </span>
                    </div>
                  ))}
                </Card>
              </section>
            ))}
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
        </div>
        <div className="min-w-0 grid gap-4">
          <ManualSteps plan={plan} prepared={prepared} open={open} />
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
    ({ id, method, ready }) =>
      (!ready && ["setup", "existing"].includes(method.value)) ||
      method.value === "alerts" ||
      id === "mail" ||
      id === "custom",
  );
  return (
    <div className="grid gap-3 text-t2 [overflow-wrap:anywhere]">
      <h2 className="font-medium text-t1">
        {commands.length ? "Docker setup" : "Manual setup"}
      </h2>
      {!!commands.length && (
        <>
          <Card flush className="divide-y divide-line overflow-hidden text-t1">
            {commands.map((stack, index) => {
              const target = prepared.targets[index].target;
              const names = prepared.selected
                .filter((t) => t.method.value === target)
                .map((t) => t.name);
              return (
                <PlanTarget
                  key={stack.check}
                  profiles={prepared.targets[index].services}
                  starter={
                    plan.starter &&
                    prepared.targets[index].services.includes("ai")
                  }
                  split={target === "ssh" && prepared.targets.length > 1}
                  stack={stack}
                  tools={names}
                  remote={target === "ssh"}
                />
              );
            })}
          </Card>
          <p>Choose a machine to check, install or open its tools.</p>
        </>
      )}
      {!!connections.length && (
        <Card flush className="divide-y divide-line overflow-hidden text-t1">
          {connections.map(({ id, name, method }) => {
            const Icon = symbols[id] ?? Plug;
            return (
              <button
                key={id}
                aria-label={name}
                onClick={() => open(id)}
                className="w-full flex items-center text-left gap-3 px-4 py-3 hover:bg-card-hover"
              >
                <Icon size={17} />
                <span className="flex-1">
                  {method.value === "existing" ? "Connect " : "Set up "}
                  {name}
                </span>
                <ArrowRight size={15} />
              </button>
            );
          })}
        </Card>
      )}
      {choices.mail === "send" && (
        <p>Enable sending per inbox and trust your iPhone to reply.</p>
      )}
      {choices.email && (
        <p>
          Email AI shares message text with the model you save in AI defaults.
        </p>
      )}
      {Object.values(choices).includes("chatgpt") && (
        <p>Sign in under AI defaults. Requests use your ChatGPT allowance.</p>
      )}
      {(choices.speech === "local" || choices.writing) && (
        <Button size="md" className="h-10" onClick={() => open("writing")}>
          Set up Mac writing tools <ArrowRight size={14} />
        </Button>
      )}
      {choices.speech === "existing" && (
        <p>
          After connecting, select Dashboard dictation service in the Mac menu.
        </p>
      )}
      {choices.writing === "provider" && (
        <p>Proofreading supports Ollama and OpenAI-compatible models.</p>
      )}
    </div>
  );
}
