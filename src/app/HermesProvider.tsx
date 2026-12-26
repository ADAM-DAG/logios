import { useState } from "react";
import { Boxes, Check, ChevronDown, Cpu, Terminal } from "lucide-react";
import { Button, ProviderIcon } from "@/ui";
import { machineBridge } from "./Machines";

import groups from "../../installer/providers.json";
export const defaultProvider = "openai-codex";
export function providerName(id: string) {
  if (id === defaultProvider) return "ChatGPT subscription";
  if (id === "ollama") return "Ollama";
  return (
    Object.values(groups)
      .flatMap(Object.entries)
      .find(([key]) => key === id)?.[1] ?? "All Hermes providers"
  );
}

export function HermesProvider({
  value,
  change,
  disabled,
}: {
  value: string;
  change: (id: string) => void;
  disabled?: boolean;
}) {
  const other = value !== defaultProvider && value !== "ollama";
  const row =
    "flex items-center gap-3 text-left w-full px-4 py-3 hover:bg-card-hover aria-pressed:bg-raise-3 disabled:opacity-60";
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-3 text-lg font-medium tracking-tight">
        What should power Hermes?
      </legend>
      <div className="grid grid-cols-1 divide-y divide-line border border-line rounded-xl overflow-hidden bg-card">
        <button
          className={row}
          aria-pressed={value === defaultProvider}
          onClick={() => change(defaultProvider)}
        >
          <ProviderIcon
            provider="chatgpt"
            color="currentColor"
            className="size-5 shrink-0"
          />
          <span className="flex-1">
            <span className="block font-medium">ChatGPT subscription</span>
            <span className="block text-sm text-t2">
              Sign in with your plan via Codex. No API key.
            </span>
          </span>
          {value === defaultProvider && <Check size={17} />}
        </button>
        <button
          className={row}
          aria-pressed={value === "ollama"}
          onClick={() => change("ollama")}
        >
          <Cpu size={20} className="shrink-0" />
          <span className="flex-1">
            <span className="block font-medium">Local models with Ollama</span>
            <span className="block text-sm text-t2">
              Run models on this server’s hardware.
            </span>
          </span>
          {value === "ollama" && <Check size={17} />}
        </button>
        <label
          className={
            row +
            " relative focus-within:ring-1 ring-inset ring-t2 " +
            (other ? "bg-raise-3" : "")
          }
        >
          <Boxes size={20} className="shrink-0" />
          <span className="flex-1">
            <span className="block font-medium">
              {other ? providerName(value) : "Another provider"}
            </span>
            <span className="block text-sm text-t2">
              {other
                ? "Change provider"
                : "Claude, Nous, Gemini, API keys and more"}
            </span>
          </span>
          <ChevronDown size={16} />
          <select
            aria-label="Other Hermes providers"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            value={other ? value : ""}
            onChange={(e) => change(e.target.value)}
          >
            <option value="" disabled>
              Choose a provider
            </option>
            {Object.entries(groups).map(([group, entries]) => (
              <optgroup key={group} label={group}>
                {Object.entries(entries)
                  .filter(([id]) => id !== defaultProvider)
                  .map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
      </div>
    </fieldset>
  );
}

export function HermesSignIn({
  host,
  provider,
}: {
  host: string;
  provider: string;
}) {
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [opened, mark] = useState(false);
  const chatGPT = provider === defaultProvider;
  async function launch(id: string) {
    wait(true);
    fail("");
    try {
      const result = await machineBridge()?.postMessage({
        action: "hermesProvider",
        value: host,
        provider: id,
      });
      if (result?.state === "opened") mark(true);
      else fail(result?.error ?? "Use the Terminal guide to set up Hermes.");
    } catch {
      fail("Couldn’t open Terminal. Use the manual setup guide.");
    } finally {
      wait(false);
    }
  }
  return (
    <section className="grid gap-3 rounded-xl bg-card border border-line p-4">
      <h3 className="font-medium">
        {opened
          ? "Finish in Terminal"
          : chatGPT
            ? "Connect your ChatGPT subscription"
            : "Choose a model in Hermes"}
      </h3>
      <p className="text-sm text-t2 break-words">
        {chatGPT
          ? "Open the link Hermes shows in Terminal and enter its device code. "
          : "Follow the private prompts in Terminal. "}
        Choose a model, then approve the Hermes restart. Credentials stay on{" "}
        {host}.
      </p>
      <Button
        size="md"
        disabled={busy}
        variant={opened ? "soft" : "solid"}
        onClick={() => launch(provider)}
      >
        <Terminal size={15} />
        {opened
          ? "Reopen setup"
          : chatGPT
            ? "Sign in with ChatGPT"
            : provider === "all"
              ? "Open Hermes providers"
              : "Set up " + providerName(provider)}
      </Button>
      {provider !== "all" && (
        <Button variant="ghost" disabled={busy} onClick={() => launch("all")}>
          Choose another provider
        </Button>
      )}
      {error && (
        <p role="alert" className="text-warn">
          {error}
        </p>
      )}
      <p className="text-sm text-t2">
        After setup, open this dashboard and choose Hermes · default in AI
        defaults. Run Test chat to verify your account.
      </p>
    </section>
  );
}
