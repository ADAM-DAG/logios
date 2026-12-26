import { useRef, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  BookOpen,
  Bot,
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
import { Example, MachineMap } from "./SetupExamples";
import {
  aiTools,
  effectiveChoices,
  groups,
  instructions,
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
  items,
  step,
  go,
  plan,
  change,
  open,
  tutorial,
}: {
  items: IntegrationItem[];
  step: AgentStep;
  go: (step: AgentStep) => void;
  plan: Plan;
  change: (plan: Plan) => void;
  open: (id?: string) => void;
  tutorial: () => void;
}) {
  const catalog = tools(items);
  const prepared = prepare(plan, catalog);
  const chosen = effectiveChoices(plan);
  const { selected, targets, remote, ai, valid } = prepared;
  const [sample, show] = useState(
    aiTools.find((id) => plan.choices[id]) ?? "models",
  );
  function choose(id: string, value?: string) {
    const choices = { ...plan.choices };
    if (value) choices[id] = value;
    else {
      delete choices[id];
      if (choices.models === id) choices.models = "chat";
    }
    const next = { ...plan, choices };
    if (!prepare(next, catalog).ai) next.starter = false;
    change(next);
  }
  function option(tool: Tool) {
    const { id, name, detail, methods } = tool;
    const active = !!chosen[id];
    const compact = !aiTools.includes(id);
    return (
      <Choice
        key={id}
        icon={symbols[id] ?? Plug}
        name={name}
        detail={detail}
        active={active}
        compact={compact}
        select={() => {
          if (!compact) show(id);
          choose(id, active ? undefined : methods[0].value);
        }}
      />
    );
  }

  if (step === "welcome")
    return (
      <>
        <p className="text-lg text-t2">
          Select a tool to see an example. Leave all three off if you only want
          plugins.
        </p>
        <div className="grid md:grid-cols-2 gap-5">
          <div className="grid gap-3">
            {catalog
              .filter((t) => aiTools.includes(t.id))
              .map((tool) => (
                <div className="grid gap-2 min-w-0" key={tool.id}>
                  {option(tool)}
                  {chosen[tool.id] && (
                    <label className="flex items-center flex-wrap gap-2 text-sm text-t2 px-1">
                      {tool.id === "models"
                        ? "Chat provider"
                        : tool.id === "writing"
                          ? "Writing model"
                          : "Speech recognition"}
                      <select
                        aria-label={tool.name + " preference"}
                        value={chosen[tool.id]}
                        onChange={(event) =>
                          choose(tool.id, event.target.value)
                        }
                        className="min-w-0 max-w-full ml-auto rounded-md border border-line-2 bg-card text-t1 px-2 py-1.5"
                      >
                        {tool.methods
                          .filter(
                            (m) =>
                              !["ssh", "mac"].includes(m.value) ||
                              m.value === chosen[tool.id],
                          )
                          .map((m) => (
                            <option key={m.value} value={m.value}>
                              {m.label}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                </div>
              ))}
          </div>
          <Example id={sample} />
        </div>
        <div className="grid sm:grid-cols-2 sm:items-center gap-4 pt-2">
          <Button
            variant="solid"
            size="md"
            className="h-12 text-base"
            onClick={() => go("machines")}
          >
            <Bot size={19} />
            Set up with my AI agent
            <ArrowRight size={16} />
          </Button>
          <p className="text-t2">
            Choose your machines and plugins next. At the end, copy your plan
            into a coding agent you already use.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-5 pt-4 border-t border-line">
          <Button variant="ghost" size="md" onClick={tutorial}>
            <BookOpen size={16} />
            Walk me through it
          </Button>
          <Button variant="ghost" size="md" onClick={() => open()}>
            <Settings size={16} />
            Go straight to settings
          </Button>
        </div>
      </>
    );

  if (step === "machines") {
    const invalid = plan.server && !validHost(plan.host);
    return (
      <>
        <p className="text-lg text-t2">
          Logios stays on this Mac. Add a Linux server if you want to run some
          tools there.
        </p>
        <div className="grid md:grid-cols-2 gap-5">
          <div className="grid gap-3">
            <Choice
              icon={Laptop}
              name="This Mac"
              detail="Run tools here or connect to existing services."
              active={!plan.server}
              select={() => change(withoutServer(plan, catalog))}
            />
            <Choice
              icon={Server}
              name="Mac + Linux server"
              detail="Choose which tools to install on each machine."
              active={plan.server}
              select={() => change({ ...plan, server: true })}
            />
            {plan.server && (
              <label className="grid gap-1.5 pt-1">
                <span className="font-medium">Server address</span>
                <input
                  value={plan.host}
                  aria-label="SSH host"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={!!plan.host && invalid}
                  aria-describedby="host-hint"
                  placeholder="user@home-server"
                  className="min-w-0 w-full border border-line-2 bg-card rounded-md px-3 py-2.5"
                  onChange={(e) =>
                    change({ ...plan, host: e.target.value.trim() })
                  }
                />
                <span
                  id="host-hint"
                  className={
                    "text-sm " +
                    (plan.host && invalid ? "text-warn" : "text-t2")
                  }
                >
                  {plan.host && invalid
                    ? "Enter an SSH alias or user@host without a port, spaces or password."
                    : "Use an SSH alias or user@host. Only the plan for a server install includes this address."}
                </span>
              </label>
            )}
          </div>
          <MachineMap server={plan.server} host={invalid ? "" : plan.host} />
        </div>
        <div className="flex justify-end">
          <Next
            label="Choose plugins"
            disabled={invalid}
            onClick={() => go("plugins")}
          />
        </div>
      </>
    );
  }

  if (step === "plugins") {
    const plugins = catalog.filter((t) => !aiTools.includes(t.id));
    const total = plugins.filter((t) => chosen[t.id]).length;
    return (
      <>
        <p className="text-lg text-t2">
          {plan.choices.models
            ? "For chat, pick an AI provider or let your agent help you choose. All other plugins are optional."
            : "Select the services you want to see in Logios. You can change them later in Settings."}
        </p>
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
              ? selected.length + " selected across all steps"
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
        <p className="text-lg text-t2 [overflow-wrap:anywhere]">
          {selected.some((t) => t.methods.some((m) => m.value === "mac"))
            ? "Use what you already have or ask your agent to install a service on this Mac" +
              (plan.server ? " or " + plan.host : "") +
              "."
            : "Review your preferences. You’ll enter any account details privately in Settings."}
        </p>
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
        {plan.server && !remote && (
          <span className="text-t2">
            Your plan doesn’t use the Linux server yet.{" "}
            {selected.some((t) => t.methods.some((m) => m.value === "ssh"))
              ? "Choose it in a tool’s menu to include it in the plan."
              : "Go back and select an installable plugin such as Ollama to use the server."}
          </span>
        )}
        {targets.length > 0 && (
          <p className="text-t2">
            Each machine with a new installation needs Docker and gets its own
            dashboard. Data stays separate.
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
  const { selected, valid, ai, remote, targets } = prepared;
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
      label: "Connections and preferences",
      Icon: Cable,
      rows: selected.filter(
        (t) => !["mac", "ssh", "local", "apple"].includes(t.method.value),
      ),
    },
  ];
  return (
    <>
      <p className="text-lg text-t2">
        Keep Logios open. Copy the plan into a coding agent with terminal access
        to your Mac, then approve the changes you want.
      </p>
      <div className="grid gap-4">
        {sections
          .filter((s) => s.rows.length)
          .map(({ label, Icon, rows }) => (
            <section key={label}>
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
                        : method.label}
                    </span>
                  </div>
                ))}
              </Card>
            </section>
          ))}
      </div>
      {!!targets.length && (
        <p className="text-t2">
          Each Docker installation includes a separate dashboard.{" "}
          {ai &&
            "Ollama and Hermes install together " +
              (plan.starter
                ? "with both Qwen starter models."
                : "without starter models.")}
        </p>
      )}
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
        <Button
          size="md"
          variant="ghost"
          className="h-10"
          onClick={() =>
            open(selected.length === 1 ? selected[0].id : undefined)
          }
        >
          Open settings <ArrowRight size={16} />
        </Button>
      </div>
    </>
  );
}
