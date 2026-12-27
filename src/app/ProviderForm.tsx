import { SpeechSetup } from "./SpeechSetup";
import { useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Boxes,
  Laptop,
  Plug,
  ChevronLeft,
} from "lucide-react";
import { Button } from "@/ui";
import { macApp } from "@/lib/services";
import { validHost } from "./agentPlan";
import { ServerInstall } from "./ServerInstall";
import { Command } from "./SetupArt";
import type { IntegrationItem } from "./Integration";

type Step = {
  title: string;
  detail: string;
  url?: string;
  action?: string;
  command?: string;
};
const guides: Record<string, { address: string; steps: Step[] }> = {
  hermes: {
    address: "http://127.0.0.1:8642",
    steps: [
      {
        title: "Install Hermes",
        detail:
          "Follow the macOS CLI instructions. Come back when Terminal recognizes hermes.",
        url: "https://hermesagent.com/docs/getting-started/installation",
        action: "Open install guide",
      },
      {
        title: "Choose a model",
        detail:
          "Run this in Terminal. Choose your provider in Hermes and check its costs before signing in.",
        command: "hermes setup",
      },
      {
        title: "Limit the agent’s access",
        detail:
          "For setup and email, turn off tools for the API server. Use a separate profile if your current agent needs them.",
        command: "hermes tools",
      },
      {
        title: "Enable the private API",
        detail:
          "In ~/.hermes/.env set API_SERVER_ENABLED=true and API_SERVER_KEY to a new random password. Keep the default local address.",
        url: "https://hermesagent.com/docs/user-guide/features/api-server",
        action: "See API settings",
      },
      {
        title: "Start the gateway",
        detail:
          "Leave this Terminal open. Once you see port 8642, enter the API server key in Logios.",
        command: "hermes gateway",
      },
    ],
  },
  ollama: {
    address: "http://127.0.0.1:11434",
    steps: [
      {
        title: "Install and open Ollama",
        detail: "Open the Mac app and allow the command-line tool if prompted.",
        url: "https://ollama.com/download/mac",
        action: "Get Ollama",
      },
      {
        title: "Add a local model",
        detail:
          "Already have a model? Skip this download. Otherwise check the license, then run this example in Terminal (about 1 GB).",
        url: "https://ollama.com/library/gemma3:1b",
        action: "View Gemma 3",
        command: "ollama pull gemma3:1b",
      },
    ],
  },
  compatible: {
    address: "http://127.0.0.1:1234/v1",
    steps: [
      {
        title: "Open LM Studio",
        detail:
          "Download a model that fits your Mac and load it. Check its size and license first.",
        url: "https://lmstudio.ai/download",
        action: "Get LM Studio",
      },
      {
        title: "Start the local server",
        detail:
          "In Developer, start the server. Keep network sharing off. Use the displayed port and include /v1.",
      },
    ],
  },
};

export function InstallButton({ install }: { install: () => void }) {
  return (
    <Button className="justify-self-start" onClick={install}>
      <Boxes size={14} />
      Plan a Docker install
    </Button>
  );
}

export function ProviderForm({
  item,
  save,
  refresh,
  busy,
  error,
  install,
  inline,
  existing,
  preferServer,
  host,
}: {
  item: IntegrationItem & { managed: boolean };
  refresh: () => Promise<void>;
  save: (values: object, method: string) => Promise<void>;
  busy: boolean;
  error: string;
  install?: () => void;
  inline?: boolean;
  existing?: boolean;
  preferServer?: boolean;
  host?: string;
}) {
  const guide = macApp && !item.managed ? guides[item.id] : undefined;
  const server = guide && (item.id === "hermes" || item.id === "ollama");
  const [page, show] = useState<number | null | "server">(
    guide && !existing && item.status === "unknown"
      ? server && preferServer && validHost(host ?? "")
        ? "server"
        : 0
      : null,
  );
  const mac = typeof page === "number";
  const [address, setAddress] = useState(item.target?.url ?? "");
  const [attempt, reset] = useState(0);
  const localWorkflows = item.id === "n8n" && item.managed;
  const step = mac && guide?.steps[page];
  const field =
    "w-full min-w-0 bg-bg border border-line rounded-md px-3 py-2 text-base text-t1 placeholder:text-t3";
  const label =
    item.id === "hermes"
      ? "API server key"
      : item.id === "n8n"
        ? "n8n API key"
        : "API key";
  const controls = (
    <>
      {guide && (
        <div className="flex gap-2 flex-wrap">
          {server && (
            <ServerInstall
              name={item.name}
              primary={page === "server"}
              host={host}
              disabled={busy}
              existing={() => show(null)}
            />
          )}
          <Button
            size="md"
            disabled={busy}
            aria-pressed={mac}
            variant={mac ? "solid" : "soft"}
            onClick={() => show(0)}
          >
            <Laptop size={15} />
            Set up on Mac
          </Button>
          <Button
            size="md"
            disabled={busy}
            aria-pressed={page === null}
            variant={page === null ? "solid" : "soft"}
            onClick={() => show(null)}
          >
            <Plug size={15} />
            Connect existing
          </Button>
        </div>
      )}
      {page === "server" ? (
        <div className="grid gap-1 py-2">
          <h3 className="font-medium text-base break-all">
            {item.name} on {host}
          </h3>
          <p className="text-t2">
            {item.id === "hermes"
              ? "Choose a provider or local models. For a ChatGPT plan, select ChatGPT above."
              : "Run local models with Hermes and Ollama on this Linux server."}
          </p>
        </div>
      ) : step && mac && guide ? (
        <div className="grid gap-3 min-w-0 py-2">
          <div className="flex gap-1" aria-hidden>
            {guide.steps.map((s, i) => (
              <span
                key={s.title}
                className={
                  "h-1 rounded-full flex-1 " +
                  (i <= page ? "bg-t1" : "bg-fill-2")
                }
              />
            ))}
          </div>
          <div aria-live="polite">
            <p className="mt-1 mb-2 font-medium text-lg">
              {page + 1}. {step.title}
            </p>
            <p className="text-t2 [overflow-wrap:anywhere]">{step.detail}</p>
          </div>
          {step.url && (
            <a
              className="flex gap-1 items-center underline underline-offset-4 w-fit"
              href={step.url}
              target="_blank"
              rel="noreferrer"
            >
              {step.action}
              <ArrowUpRight size={14} />
            </a>
          )}
          {step.command && <Command value={step.command} />}
          <div className="flex justify-between gap-2 pt-2">
            <Button
              size="md"
              variant="ghost"
              onClick={() => show(page > 0 ? page - 1 : null)}
            >
              <ChevronLeft size={15} />
              Back
            </Button>
            <Button
              size="md"
              variant="solid"
              onClick={() => {
                if (page < guide.steps.length - 1) show(page + 1);
                else {
                  setAddress(guide.address);
                  show(null);
                }
              }}
            >
              {page === guide.steps.length - 1 ? "Use local address" : "Next"}
              <ArrowRight size={15} />
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="grid gap-3 min-w-0"
          onSubmit={(e) => {
            e.preventDefault();
            const data = Object.fromEntries(new FormData(e.currentTarget));
            if (localWorkflows && !data.url) delete data.url;
            void save(data, "PUT").finally(() => reset((n) => n + 1));
          }}
        >
          {item.managed && (
            <p className="text-t2">
              {localWorkflows
                ? "In n8n, open Settings → n8n API. Leave the address blank for the bundled editor."
                : "Managed by Docker. Saving another server overrides this connection."}
            </p>
          )}
          {item.id === "speech" && (
            <p className="text-t2">
              Use a service that supports /health and /v1/audio/transcriptions.
            </p>
          )}
          {item.id === "hermes" && (
            <p className="text-t2">
              Use the gateway address without /v1. Keep your provider login in
              Hermes.
            </p>
          )}
          {item.id === "compatible" && (
            <p className="text-t2">
              Include /v1. Your API must support model listing and chat
              completions. Fees may apply.
            </p>
          )}
          {item.id === "n8n" && !item.managed && (
            <p className="text-t2">
              For workflow counts, create a key in n8n → Settings → n8n API.
            </p>
          )}
          <label className="grid gap-1 text-t2">
            Server URL
            <input
              className={field}
              required={!localWorkflows}
              type="url"
              aria-label="Server URL"
              name="url"
              autoCapitalize="none"
              spellCheck={false}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={
                guide?.address ??
                (localWorkflows
                  ? "Bundled n8n server"
                  : "https://service.example.org")
              }
            />
          </label>
          {guide && address !== guide.address && (
            <Button
              className="justify-self-start"
              disabled={busy}
              onClick={() => {
                setAddress(guide.address);
                reset((n) => n + 1);
              }}
            >
              Use local address
            </Button>
          )}
          <label className="grid gap-1 text-t2">
            {label}
            <input
              key={attempt}
              className={field}
              type="password"
              autoComplete="new-password"
              name="secret"
              required={localWorkflows}
              aria-label="Credential"
              placeholder={localWorkflows ? "Required" : "If required"}
            />
          </label>
          <p className="text-xs text-t2">
            Saved on {macApp ? "this Mac" : "this server"}. Use HTTPS for remote
            services.
            {item.status !== "unknown" &&
              guides[item.id] &&
              " Changing providers clears their saved defaults."}
          </p>
          {error && (
            <p role="alert" className="text-warn">
              {error}
            </p>
          )}
          <div className="flex gap-2 flex-wrap">
            <Button disabled={busy} type="submit" variant="solid" size="md">
              {busy ? "Checking…" : "Test and save"}
            </Button>
            {!item.managed && item.status !== "unknown" && (
              <Button
                disabled={busy}
                size="md"
                onClick={() => {
                  if (confirm("Disconnect " + item.name + "?"))
                    void save({}, "DELETE");
                }}
              >
                Disconnect
              </Button>
            )}
          </div>
        </form>
      )}
      {install && !server && item.id !== "speech" && (
        <InstallButton install={install} />
      )}
    </>
  );
  return (
    <div
      className={"grid gap-3 min-w-0 text-sm " + (inline ? "" : "px-4 pb-4")}
    >
      {item.id === "speech" && !(inline && existing) ? (
        <SpeechSetup item={item} host={host} refresh={refresh}>
          {controls}
        </SpeechSetup>
      ) : (
        controls
      )}
    </div>
  );
}
