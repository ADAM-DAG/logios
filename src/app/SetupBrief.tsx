import { useState, useRef } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/ui";
import { instructions, type Plan, type prepare } from "./agentPlan";

export function SetupBrief({
  plan,
  prepared,
}: {
  plan: Plan;
  prepared: ReturnType<typeof prepare>;
}) {
  const { valid, remote } = prepared;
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
  return (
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
export function AgentAdvice() {
  const [step, setStep] = useState<keyof typeof prompts>("plugins");
  const [copy, setCopy] = useState<"idle" | "manual" | "done">("idle");
  const task =
    prompts[step] +
    " Ask one question at a time. Give advice only. Do not access machines, make changes or ask for secrets.";
  return (
    <details className="mt-2 text-sm text-t2">
      <summary className="cursor-pointer hover:text-t1">
        Ask my own AI agent
      </summary>
      <div className="grid gap-2 pt-3">
        <select
          aria-label="Advice topic"
          className="bg-card rounded-md border border-line p-2 text-t1"
          value={step}
          onChange={(e) => {
            setStep(e.target.value as keyof typeof prompts);
            setCopy("idle");
          }}
        >
          <option value="plugins">Which plugins to use</option>
          <option value="ai">Choosing AI models</option>
          <option value="machines">Mac or Linux</option>
          <option value="configure">Reviewing an install</option>
        </select>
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
    </details>
  );
}
