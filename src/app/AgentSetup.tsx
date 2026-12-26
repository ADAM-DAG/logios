import { useRef, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  Check,
  Copy,
  MessageCircle,
  Plug,
  Server,
  SpellCheck,
} from "lucide-react";
import { Button, Card } from "@/ui";
import { icons } from "@/lib/services";
import type { IntegrationItem } from "./Integration";
import {
  instructions,
  prepare,
  tools,
  type AgentStep,
  type Plan,
} from "./agentPlan";

const symbols: typeof icons = {
  ...icons,
  models: MessageCircle,
  writing: SpellCheck,
};

export function AgentSetup({
  items,
  step,
  go,
  plan,
  change,
  open,
}: {
  items: IntegrationItem[];
  step: AgentStep;
  go: (step: AgentStep) => void;
  plan: Plan;
  change: (plan: Plan) => void;
  open: (id?: string) => void;
}) {
  const catalog = tools(items);
  const prepared = prepare(plan, catalog);
  const { selected, targets, remote, ai, valid } = prepared;
  const [copy, setCopy] = useState<"idle" | "manual" | "copied">("idle");
  const field = useRef<HTMLTextAreaElement>(null);
  const preview = useRef<HTMLDetailsElement>(null);
  function choose(id: string, value?: string) {
    const choices = { ...plan.choices };
    if (value) choices[id] = value;
    else delete choices[id];
    const next = { ...plan, choices };
    const updated = prepare(next, catalog);
    if (!updated.ai) next.starter = false;
    if (!updated.remote) next.host = "";
    change(next);
  }
  if (step === "agent")
    return (
      <>
        <p className="text-t2 text-lg">
          Pick as many as you like. You can change these later in Settings.
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {catalog.map(({ id, name, detail, methods }) => {
            const Icon = symbols[id] ?? Plug;
            const active = !!plan.choices[id];
            return (
              <motion.button
                type="button"
                key={id}
                aria-pressed={active}
                aria-label={name}
                whileTap={{ scale: 0.98 }}
                onClick={() =>
                  choose(id, active ? undefined : methods[0].value)
                }
                className={
                  "flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors " +
                  (active
                    ? "bg-raise-3 border-t1"
                    : "bg-card border-line hover:bg-card-hover hover:border-line-2")
                }
              >
                <Icon className="shrink-0" size={19} strokeWidth={1.7} />
                <span className="flex-1 min-w-0 [overflow-wrap:anywhere]">
                  <span className="block font-medium">{name}</span>
                  <span className="block text-sm text-t2">{detail}</span>
                </span>
                <span
                  aria-hidden
                  className={
                    "grid place-items-center size-4 rounded-full shrink-0 " +
                    (active ? "bg-white text-black" : "border border-t3")
                  }
                >
                  {active && <Check size={12} strokeWidth={3} />}
                </span>
              </motion.button>
            );
          })}
        </div>
        <div className="sticky bottom-0 flex items-center justify-between gap-2 bg-bg py-3">
          <span className="text-t2" role="status">
            {selected.length} selected
          </span>
          <Button
            size="md"
            className="h-11 px-5"
            variant="solid"
            disabled={!selected.length}
            onClick={() => go("configure")}
          >
            Continue <ArrowRight size={16} />
          </Button>
        </div>
      </>
    );

  if (step === "configure")
    return (
      <>
        <p className="text-t2 text-lg">
          Connect what you already use or choose a new installation.
        </p>
        <Card flush className="divide-y divide-line">
          {selected.map(({ id, name, method, methods }) => {
            const Icon = symbols[id] ?? Plug;
            return (
              <div
                key={id}
                className="flex flex-col sm:flex-row sm:items-center gap-2 px-4 py-2.5"
              >
                <span className="flex gap-2 items-center flex-1 font-medium">
                  <Icon size={17} className="text-t2" />
                  {name}
                </span>
                {methods.length > 1 ? (
                  <select
                    aria-label={name}
                    value={method.value}
                    onChange={(e) => choose(id, e.target.value)}
                    className="max-w-full min-w-0 sm:w-64 rounded-md border border-line-2 bg-raise px-2 py-2"
                  >
                    {methods.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {label}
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
        {targets.length > 0 && (
          <div className="grid gap-3">
            {remote && (
              <label className="grid gap-2">
                <span className="flex gap-2 items-center font-medium">
                  <Server size={17} />
                  Linux server
                </span>
                <input
                  value={plan.host}
                  aria-label="SSH host"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={!!plan.host && !valid}
                  aria-describedby="host-hint"
                  placeholder="user@server"
                  className="border border-line-2 bg-card rounded-md px-3 py-2.5"
                  onChange={(e) =>
                    change({ ...plan, host: e.target.value.trim() })
                  }
                />
                <span
                  id="host-hint"
                  className={plan.host && !valid ? "text-warn" : "text-t2"}
                >
                  Share only an SSH alias or user@host with your agent. No
                  passwords.
                </span>
              </label>
            )}
            <p className="text-t2">
              Each Docker host gets a separate dashboard. Your Mac dashboard
              stays local.
            </p>
            {ai && (
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 accent-white"
                  checked={plan.starter}
                  onChange={(e) =>
                    change({ ...plan, starter: e.target.checked })
                  }
                />
                <span>
                  Include both Qwen starter models
                  <span className="block text-t2">
                    Ollama and Hermes install together. Downloads are optional.
                  </span>
                </span>
              </label>
            )}
          </div>
        )}
        <Button
          size="md"
          variant="solid"
          className="h-11"
          disabled={!valid}
          onClick={() => go("review")}
        >
          Review plan <ArrowRight size={16} />
        </Button>
      </>
    );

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
  return (
    <>
      <p className="text-t2 text-lg">
        Paste the plan into a coding agent with terminal access to your Mac.
        Review any changes before approving them.
      </p>
      <Card flush className="divide-y divide-line">
        {selected.map(({ id, name, method }) => (
          <div
            key={id}
            className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-4 py-2.5"
          >
            <span className="font-medium">{name}</span>
            <span className="text-t2 [overflow-wrap:anywhere]">
              {method.value === "ssh"
                ? "Install on " + plan.host
                : method.label}
            </span>
          </div>
        ))}
        {ai && (
          <div className="px-4 py-3 text-t2">
            Ollama and Hermes install together{" "}
            {plan.starter
              ? "with both Qwen starter models"
              : "without starter models"}
            .
          </div>
        )}
      </Card>
      <details ref={preview}>
        <summary className="cursor-pointer text-t2 hover:text-t1">
          See full instructions
        </summary>
        {!!prepared.cards.length && (
          <p className="mt-2 text-t2">
            The plan includes this session’s local port so your agent can check
            the selected cards. Keep Logios open.
          </p>
        )}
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
        <p role="status" className="text-t2 text-center">
          {copy === "manual"
            ? "Press ⌘C to copy the selected instructions."
            : copy === "copied"
              ? "Paste into your agent with ⌘V. Keep passwords and keys in Logios."
              : "Nothing runs or gets sent when you copy."}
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
