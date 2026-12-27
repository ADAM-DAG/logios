import { Machines } from "./Machines";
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
import { icons, macApp, macSettings } from "@/lib/services";
import type { TourStart } from "./SetupTour";
import type { IntegrationItem } from "./Integration";
import { describe, type AI } from "./Models";

type Step = { id: string; title: string; detail: string };
type Item = IntegrationItem & { needsKey?: boolean; managed: boolean };

function remaining(items: Item[], ai: AI, first: boolean) {
  const steps: Step[] = [];
  const available = ai.models.some(
    (m) => !(ai.needsStarter && m.id === "hermes"),
  );
  if (ai.chatStatus === "untested" || ai.chatStatus === "unavailable") {
    steps.push({
      id: "models",
      title:
        ai.chatStatus === "untested"
          ? "Test your chat model"
          : "Check your chat model",
      detail: describe(ai, ai.routes.chat),
    });
  } else if (
    ai.chatStatus === "unselected" &&
    (available || (first && !macApp))
  ) {
    steps.push({
      id: "models",
      title: available ? "Choose a chat model" : "Set up chat",
      detail: "AI defaults",
    });
  }
  if (ai.needsStarter && !available)
    steps.push({
      id: "models",
      title: "Choose a local model",
      detail: "Download or connect a model",
    });
  if (
    items.some((i) => i.id === "ollama" && i.status === "up") &&
    !ai.models.some((m) => m.id.startsWith("local:")) &&
    !ai.needsStarter
  )
    steps.push({
      id: ai.download ? "models" : "ollama",
      title: "Add an Ollama model",
      detail: "No local models installed",
    });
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
  assist,
  first,
  resume,
  open,
  startTour,
}: {
  items: Item[];
  ai: AI;
  assist: () => void;
  first: boolean;
  resume: boolean;
  startTour: (step: TourStart) => void;
  open: (id: string) => void;
}) {
  const [agent, setAgent] = useState(false);
  const [copy, setCopy] = useState("");
  const steps = remaining(items, ai, first);
  if (!steps.length && !first && !macApp && !ai.models.length) return null;
  return (
    <section
      aria-label="Setup guide"
      className={
        macSettings
          ? "mb-4 border-b border-line pb-4"
          : "mb-6 border-y border-line py-3"
      }
    >
      <div className="flex items-center gap-2 flex-wrap">
        {!macApp && !!ai.models.length && (
          <Button size="md" variant="solid" onClick={assist}>
            <Bot size={17} /> Set up with AI
          </Button>
        )}
        {macApp ? (
          <>
            <Button
              size="md"
              className="h-9"
              variant={resume ? "solid" : "soft"}
              onClick={() => startTour(resume ? "configure" : "start")}
            >
              <SlidersHorizontal size={16} />
              {resume ? "Resume setup" : "Setup planner"}
            </Button>
            <Button
              size="md"
              variant={ai.models.length ? "solid" : "soft"}
              className="h-9"
              onClick={assist}
            >
              <Bot size={17} />
              Set up with AI
            </Button>
            {!macSettings && <Machines />}
            <Button
              size="md"
              className="h-9 sm:ml-auto"
              variant="ghost"
              onClick={() => startTour("note")}
            >
              <BookOpen size={16} />
              Setup tour
            </Button>
          </>
        ) : (
          <Button
            size="md"
            aria-expanded={agent}
            onClick={() => setAgent(!agent)}
          >
            <Bot size={17} />
            {agent ? "Set up manually" : "Use my AI agent"}
          </Button>
        )}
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
        !!steps.length && (
          <div className="flex gap-2 mt-3 flex-wrap items-center">
            <span className="text-sm text-t2 mr-1">Next steps</span>
            {steps.map(({ id, title, detail }) => {
              const Icon =
                id === "models" ? MessageCircle : icons[id] || icons.custom;
              return (
                <Button
                  key={title + id}
                  className="max-w-full h-auto py-2 whitespace-normal text-left"
                  title={detail}
                  onClick={() => open(id)}
                >
                  <Icon size={14} className="shrink-0" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {title}
                  </span>
                  <ChevronRight size={13} />
                </Button>
              );
            })}
          </div>
        )
      )}
    </section>
  );
}
