import { useState } from "react";
import {
  BookOpen,
  Bot,
  SlidersHorizontal,
  ChevronRight,
  Copy,
  MessageCircle,
} from "lucide-react";
import { Button, Card } from "@/ui";
import { icons, macApp } from "@/lib/services";
import type { TourStart } from "./SetupTour";
import type { IntegrationItem } from "./Integration";
import { describe, type AI } from "./Models";

type Step = { id: string; title: string; detail: string };
type Item = IntegrationItem & { needsKey?: boolean; managed: boolean };

function remaining(items: Item[], ai: AI, first: boolean) {
  const steps: Step[] = [];
  const hasProvider =
    ai.plan?.connected ||
    items.some(
      (item) =>
        ["hermes", "ollama", "compatible"].includes(item.id) &&
        item.status !== "unknown",
    );
  if (ai.chatStatus === "untested") {
    steps.push({
      id: "models",
      title: "Test your chat model",
      detail:
        describe(ai, ai.routes.chat) +
        " is selected. Send a short test to check for a reply.",
    });
  } else if (ai.chatStatus === "unavailable") {
    steps.push({
      id: "models",
      title: "Check your chat model",
      detail:
        "The selected model is unavailable. Reconnect its provider or choose another model.",
    });
  } else if (ai.chatStatus === "unselected" && (hasProvider || first)) {
    steps.push({
      id: "models",
      title: hasProvider ? "Choose a chat model" : "Set up chat",
      detail: ai.needsStarter
        ? "The default Hermes model is missing. Download it or choose another provider."
        : hasProvider
          ? "Choose a default for chat, save it and test a reply."
          : "Connect Hermes, Ollama or another provider if you want to use AI.",
    });
  }
  for (const item of items) {
    if (item.paused || item.shortcut) continue;
    const { id, name } = item;
    if (item.status === "down" || item.partial) {
      steps.push({
        id,
        title: "Check " + name,
        detail: item.partial
          ? "Some checks failed. Review access and refresh."
          : "Unreachable. Check the service and its connection settings.",
      });
    } else if (item.needsKey) {
      steps.push({
        id,
        title: "Connect n8n workflows",
        detail:
          "Sign in or create the owner account, then add an API key to show workflows.",
      });
    } else if (item.installed && id === "restic") {
      if (!item.installed.volumes)
        steps.push({
          id,
          title: "Make a first stack backup",
          detail:
            "Restic is installed. No full stack snapshot has been recorded.",
        });
    } else if (item.installed && item.status === "unknown") {
      steps.push({
        id,
        title: "Set up " + name,
        detail:
          "Open the installed app, finish its own setup and connect it to Logios.",
      });
    }
  }
  return steps;
}

// Keep the prompt independent of the owner's host, service URLs and account data.
const guide =
  "Walk me through configuring my existing Logios dashboard. Read AGENTS.md in my Logios folder. Ask one question at a time about my goals, where it runs and which services to install, connect or skip. Ask about AI models and Hermes separately. Explain downloads and costs, and wait for approval before any changes. Guide me through entering credentials privately in Settings. Verify a real chat reply and each chosen feature with me. List any remaining steps.";

export function SetupGuide({
  items,
  ai,
  first,
  resume,
  open,
  startTour,
}: {
  items: Item[];
  ai: AI;
  first: boolean;
  resume: boolean;
  startTour: (step: TourStart) => void;
  open: (id: string) => void;
}) {
  const [agent, setAgent] = useState(false);
  const [copy, setCopy] = useState("");
  const steps = remaining(items, ai, first);
  if (!steps.length && !first && !macApp) return null;
  return (
    <section aria-label="Setup guide" className="mb-8">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="text-xl font-medium tracking-tight">
          {steps.length ? "Next steps" : "Make Logios yours"}
        </h2>
        <div className="flex flex-wrap gap-2">
          {macApp && (
            <Button
              size="md"
              className="h-10"
              onClick={() => startTour("note")}
            >
              <BookOpen size={16} /> Setup tour
            </Button>
          )}
          <Button
            size="md"
            variant="solid"
            className="h-10 px-4"
            aria-expanded={macApp ? undefined : agent}
            onClick={() =>
              macApp
                ? startTour(resume ? "review" : "machines")
                : setAgent(!agent)
            }
          >
            {macApp ? <SlidersHorizontal size={18} /> : <Bot size={18} />}
            {macApp
              ? resume
                ? "Resume setup"
                : "Setup planner"
              : agent
                ? "Set up manually"
                : "Use my AI agent"}
          </Button>
        </div>
      </div>
      {agent ? (
        <Card className="mt-3">
          <p className="mb-3">
            Paste these instructions into your coding agent with access to the
            Logios folder.
          </p>
          <p className="text-sm text-t2 select-all">{guide}</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(guide);
                  setCopy("Copied");
                } catch {
                  setCopy("Select the instructions above and copy them.");
                }
              }}
            >
              <Copy size={14} />
              Copy instructions
            </Button>
            <span role="status" className="text-sm text-t2">
              {copy}
            </span>
          </div>
        </Card>
      ) : (
        <>
          <p className="mt-1 text-sm text-t2">
            {first
              ? "Your dashboard is running. Set up the features you want now or come back to Settings later."
              : steps.length
                ? "You can finish these connections at any time."
                : "Revisit the tutorial or get help connecting a service."}
          </p>
          {!!steps.length && (
            <Card flush className="mt-4 divide-y divide-line overflow-hidden">
              {steps.map(({ id, title, detail }) => {
                const Icon =
                  id === "models" ? MessageCircle : icons[id] || icons.custom;
                return (
                  <button
                    key={id}
                    onClick={() => open(id)}
                    className="flex items-center gap-3 px-4 py-3.5 w-full hover:bg-card-hover text-left"
                  >
                    <Icon
                      size={18}
                      strokeWidth={1.6}
                      className="text-t2 shrink-0"
                    />
                    <span className="flex-1 min-w-0">
                      <span className="block font-medium [overflow-wrap:anywhere]">
                        {title}
                      </span>
                      <span className="block text-sm text-t2 [overflow-wrap:anywhere]">
                        {detail}
                      </span>
                    </span>
                    <ChevronRight className="text-t2 shrink-0" size={15} />
                  </button>
                );
              })}
            </Card>
          )}
        </>
      )}
    </section>
  );
}
