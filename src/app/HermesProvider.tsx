import { useEffect, useRef, useState } from "react";
import {
  Boxes,
  Check,
  ChevronDown,
  Cpu,
  MessageCircle,
  Terminal,
} from "lucide-react";
import { ProviderIcon } from "@/ui/ProviderIcon";
import { chatGPTViaNous, hermesLoginProvider, nousSettings } from "./agentPlan";
import { Button } from "@/ui";
import { machineBridge, type MachineResponse } from "./Machines";

import groups from "../../installer/providers.json";
export const defaultProvider = "nous";
export function providerName(id: string) {
  if (id === chatGPTViaNous) return "ChatGPT subscription via Nous Portal";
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
  const other =
    value !== defaultProvider && value !== "ollama" && value !== chatGPTViaNous;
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
          <MessageCircle size={20} className="shrink-0" />
          <span className="flex-1">
            <span className="block font-medium">Nous Portal</span>
            <span className="block text-sm text-t2">
              Sign in with your Nous account.
            </span>
          </span>
          {value === defaultProvider && <Check size={17} />}
        </button>
        <button
          className={row}
          aria-pressed={value === chatGPTViaNous}
          onClick={() => change(chatGPTViaNous)}
        >
          <ProviderIcon
            provider="chatgpt"
            color="currentColor"
            className="size-5 shrink-0"
          />
          <span className="flex-1">
            <span className="block font-medium">
              {providerName(chatGPTViaNous)}
            </span>
            <span className="block text-sm text-t2">
              Use your plan for eligible GPT models.
            </span>
          </span>
          {value === chatGPTViaNous && <Check size={17} />}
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
                : "Claude, Grok, Gemini, API keys and more"}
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

export function deviceLogin(provider: string) {
  return ["nous", "xai-oauth", "minimax-oauth"].includes(provider);
}

export function HermesSignIn({
  host,
  provider,
  onActivity,
}: {
  host: string;
  provider: string;
  onActivity: (active: boolean) => void;
}) {
  const [selected, select] = useState(provider);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [opened, mark] = useState(false);
  const [login, update] = useState<MachineResponse>();
  const [choice, choose] = useState("0");
  const [copied, copy] = useState(false);
  const sharing = selected === chatGPTViaNous;
  const [linked, confirmLink] = useState(false);
  const loginProvider = hermesLoginProvider(selected);
  const name = providerName(loginProvider);
  const device = deviceLogin(loginProvider);
  // Preserve the server's original indices. A model name alone cannot establish coverage.
  const models = (login?.models ?? [])
    .map((model, index) => ({ model, index }))
    .filter(({ model }) => !sharing || /^(?:openai\/)?gpt-\d/i.test(model));
  const canSave = models.some(({ index }) => String(index) === choice);
  const phase = login?.phase;
  const session = login?.session;
  const active = phase && phase !== "connected" && phase !== "failed";
  const request = useRef(0);
  useEffect(() => {
    onActivity(!!active || busy);
    return () => onActivity(false);
  }, [active, busy, onActivity]);

  useEffect(() => {
    return () => {
      request.current++;
      if (session)
        void machineBridge()
          ?.postMessage({
            action: "hermesCancel",
            value: host,
            provider: loginProvider,
            session,
          })
          .catch(() => {});
    };
  }, [host, loginProvider, session]);

  async function send(action: string) {
    const current = ++request.current;
    const silent = action === "hermesStatus";
    if (!silent) {
      wait(true);
      fail("");
    }
    const args = {
      action,
      value: host,
      provider: loginProvider,
      session: session ?? "",
      choice,
    };
    try {
      const result = await machineBridge()?.postMessage(args);
      if (current !== request.current) {
        if (action === "hermesStart" && result?.session)
          await machineBridge()?.postMessage({
            ...args,
            action: "hermesCancel",
            session: result.session,
          });
        return;
      }
      if (result?.state === "opened") mark(true);
      else if (result?.phase) update(result);
      else {
        update(undefined);
        fail(result?.error ?? "Open Logios on your Mac to connect Hermes.");
      }
    } catch {
      if (current !== request.current) return;
      update(undefined);
      fail("Couldn’t reach Hermes. Check the server connection and try again.");
    } finally {
      if (current === request.current && !silent) wait(false);
    }
  }

  useEffect(() => {
    if (!active || phase === "models" || busy) return;
    const timer = window.setTimeout(() => void send("hermesStatus"), 650);
    return () => window.clearTimeout(timer);
  }, [login, busy]);

  function reset() {
    request.current++;
    update(undefined);
    mark(false);
    confirmLink(false);
    choose("0");
    copy(false);
    fail("");
  }

  return (
    <section className="grid gap-3 min-w-0 rounded-xl bg-card border border-line p-4">
      <h3 className="font-medium flex items-center gap-2">
        {phase === "connected"
          ? name + " connected"
          : phase === "models"
            ? "Choose a model"
            : opened
              ? "Finish in Terminal"
              : sharing
                ? "Connect ChatGPT via Nous Portal"
                : device
                  ? "Connect " + name
                  : "Choose a model in Hermes"}
      </h3>
      {phase === "device" ? (
        <>
          <p className="text-sm text-t2 break-words">
            Enter this code on the {name} sign-in page to authorize Hermes on{" "}
            {host}. Keep it private.
          </p>
          <div className="flex items-center justify-between bg-bg rounded-lg border border-line py-2 px-3 gap-2">
            <code className="text-lg tracking-wider select-all break-all">
              {login?.code}
            </code>
            <Button
              variant="ghost"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(login?.code!);
                  copy(true);
                } catch {
                  fail("Select the code and press ⌘C to copy it.");
                }
              }}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <a
            className="flex items-center justify-center h-10 rounded-lg font-medium bg-t1 text-bg"
            href={login?.url}
            target="_blank"
            rel="noreferrer"
          >
            Open {name} ↗
          </a>
          <p role="status" className="text-sm text-t2">
            Waiting for approval in your browser…
          </p>
        </>
      ) : phase === "models" ? (
        <>
          {sharing && (
            <p className="text-sm text-t2">
              {models.length
                ? "Check that your plan covers the model before saving. Logios can’t verify billing."
                : "Nous returned no GPT models. Check plan sharing and cancel setup to sign in again."}{" "}
              <a
                className="underline"
                href={nousSettings}
                target="_blank"
                rel="noreferrer"
              >
                Check Nous settings ↗
              </a>
            </p>
          )}
          <select
            disabled={!models.length}
            aria-label="Hermes model"
            className="w-full min-w-0 rounded-lg bg-bg border border-line p-3"
            value={choice}
            onChange={(e) => choose(e.target.value)}
          >
            {sharing && (
              <option value="" disabled>
                Choose a GPT model
              </option>
            )}
            {models.map(({ model, index }) => (
              <option key={index} value={index}>
                {model}
              </option>
            ))}
          </select>
          <p className="text-sm text-t2 break-words">
            This sets the default for Hermes on {host}. Your provider’s usage
            limits and charges apply.
          </p>
          <Button
            size="md"
            variant="solid"
            disabled={busy || !canSave}
            onClick={() => send("hermesSave")}
          >
            Save model and restart Hermes
          </Button>
        </>
      ) : active ? (
        <p role="status" className="text-sm text-t2">
          {phase === "waiting"
            ? "Requesting your device code…"
            : phase === "authorized"
              ? "Signed in. Loading models…"
              : "Saving the model and restarting Hermes…"}
        </p>
      ) : phase === "connected" || opened ? (
        <p role="status" className="text-sm text-t2">
          {opened && "Follow the private prompts and approve the restart. "}
          Open the server dashboard, choose Hermes · default in AI defaults and
          run Test chat.
        </p>
      ) : (
        <>
          {sharing ? (
            <>
              <p className="text-sm text-t2">
                In Linked accounts, choose ChatGPT and approve Plan sharing.
                Then sign in to Hermes with that same Nous account.
              </p>
              <a
                className="underline underline-offset-4 text-sm"
                href={nousSettings}
                target="_blank"
                rel="noreferrer"
              >
                Link ChatGPT in Nous Portal ↗
              </a>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="accent-white mt-1"
                  checked={linked}
                  disabled={busy}
                  onChange={(e) => confirmLink(e.target.checked)}
                />
                Plan sharing is on for my Nous account
              </label>
            </>
          ) : (
            <p className="text-sm text-t2 break-words">
              {device
                ? "Approve in your browser, then choose a model here."
                : "Choose a model privately in Terminal and approve the restart."}{" "}
              Credentials stay on {host}.
            </p>
          )}
          <Button
            size="md"
            disabled={busy || (sharing && !linked)}
            variant="solid"
            onClick={() => {
              choose(sharing ? "" : "0");
              copy(false);
              void send(device ? "hermesStart" : "hermesProvider");
            }}
          >
            {!device && <Terminal size={15} />}
            {device
              ? "Sign in with " + name
              : selected === "all"
                ? "Open Hermes providers"
                : "Set up " + name}
          </Button>
        </>
      )}
      {(error || login?.error) && (
        <p role="alert" className="text-warn">
          {error || login?.error}
        </p>
      )}
      {active ? (
        phase !== "saving" && (
          <Button variant="ghost" disabled={busy} onClick={reset}>
            Cancel setup
          </Button>
        )
      ) : (
        <label className="relative text-center text-sm text-t2 hover:text-t1 py-1">
          Choose another provider
          <select
            aria-label="Choose another provider"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            disabled={busy}
            value=""
            onChange={(e) => {
              reset();
              select(e.target.value);
            }}
          >
            <option value="" disabled>
              Choose a provider
            </option>
            <option value={chatGPTViaNous}>
              {providerName(chatGPTViaNous)}
            </option>
            {Object.entries(groups).map(([group, entries]) => (
              <optgroup key={group} label={group}>
                {Object.entries(entries).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
    </section>
  );
}
