import { useState, type ReactNode } from "react";
import { Tooltip } from "radix-ui";
import {
  CalendarClock,
  LayoutGrid,
  Check,
  ChevronRight,
  LockKeyhole,
  Settings2,
} from "lucide-react";
import { Button, Card, Sheet } from "@/ui";
import { icons, macApp } from "@/lib/services";
import { describe, type AI } from "./Models";
import { prepare, type Plan, type Tool } from "./agentPlan";

export type SetupEditor = (
  id: string,
  navigate: (id: string) => void,
  saved: () => void,
  plan: Plan,
) => ReactNode;

// Every action opens the real dashboard editor. Only catalog IDs and fixed
// presets come from the assistant. The editor owns secrets and validates saves.
export function SetupActions({
  draft,
  catalog,
  editor,
  ai,
  busy,
  quick,
}: {
  draft: Plan;
  catalog: Tool[];
  editor: SetupEditor;
  ai: AI;
  busy: boolean;
  quick?: { times: string[] };
}) {
  const [path, setPath] = useState<string[]>([]);
  const [saved, mark] = useState<string[]>([]);
  const editing = path.at(-1);
  const open = (id: string) => setPath((p) => [...p, id]);
  const { selected } = prepare(draft, catalog);
  const next =
    !quick && path.length === 1 && editing && saved.includes(editing)
      ? selected.find(
          (t) =>
            !t.ready &&
            !saved.includes(t.id) &&
            !["email", "models"].includes(t.id) &&
            !["ssh", "mac"].includes(t.method.value),
        )
      : undefined;
  const inbox =
    draft.inboxPreset &&
    {
      gmail: "Gmail",
      hostinger: "Hostinger Mail",
      icloud: "iCloud Mail",
      fastmail: "Fastmail",
    }[draft.inboxPreset];
  const mail = catalog.find((t) => t.id === "mail");

  const choices = [
    ...(mail && !mail.ready
      ? [
          {
            id: "mail",
            name: mail.configured
              ? "Reconnect your inbox"
              : "Connect your first inbox",
          },
        ]
      : []),
    ...(mail?.ready && ai.routes.mail === "off"
      ? [{ id: "email", name: "Enable summaries and reply drafts" }]
      : []),
    ...(!quick?.times.length
      ? [{ id: "schedule", name: "Set up a morning briefing" }]
      : []),

    { id: "widgets", name: "Make a Home widget with AI" },
  ];
  const title =
    editing === "schedule"
      ? "Daily briefings"
      : editing === "widgets"
        ? "Home widgets"
        : (catalog.find((t) => t.id === editing)?.name ?? "AI defaults");
  return (
    <Tooltip.Provider>
      <Card flush className="divide-y divide-line overflow-hidden">
        {quick
          ? choices.map(({ id, name }) => {
              const Icon =
                id === "schedule"
                  ? CalendarClock
                  : id === "widgets"
                    ? LayoutGrid
                    : (icons[id] ?? Settings2);
              return (
                <button
                  key={id}
                  disabled={busy}
                  onClick={() => open(id)}
                  className="flex items-center gap-3 px-4 py-3 w-full text-left text-sm hover:bg-card-hover"
                >
                  <Icon size={16} className="text-t2" />
                  {name}
                  <ChevronRight className="ml-auto text-t2" size={16} />
                </button>
              );
            })
          : selected
              .sort(
                (a, b) =>
                  Number(!!a.ready) - Number(!!b.ready) ||
                  Number(["models", "email"].includes(a.id)) -
                    Number(["models", "email"].includes(b.id)),
              )
              .map((t) => {
                const Icon = icons[t.id] ?? Settings2;
                const route =
                  t.id === "email"
                    ? ai.routes.mail
                    : t.id === "models"
                      ? ai.routes.chat
                      : undefined;
                const install =
                  macApp && ["ssh", "mac"].includes(t.method.value);
                const existing =
                  saved.includes(t.id) ||
                  t.ready ||
                  (!!route && route !== "off");
                const detail =
                  route && route !== "off"
                    ? describe(ai, route)
                    : t.id === "github" && draft.githubRepo && !t.configured
                      ? draft.githubRepo + " · Review and connect"
                      : t.id === "mail" && draft.inboxUsers
                        ? (inbox ?? "Mail") + " · Review multiple inboxes"
                        : t.id === "mail" && inbox && !existing
                          ? inbox + " · Review and sign in"
                          : existing
                            ? "Connected"
                            : install
                              ? t.method.label + " · Review below"
                              : t.id === "mail"
                                ? "Choose your provider and sign in"
                                : t.method.label;
                const row = (
                  <>
                    <Icon size={18} className="shrink-0 text-t2" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{t.name}</span>
                      <span className="block text-sm text-t2 break-words">
                        {detail}
                      </span>
                    </span>
                    {existing && (
                      <Check
                        size={16}
                        className="text-ok"
                        aria-label="Connected"
                      />
                    )}
                    {!install && <ChevronRight className="text-t2" size={16} />}
                  </>
                );
                const cls =
                  "flex gap-3 items-center w-full text-left px-4 py-3";
                return install ? (
                  <div className={cls} key={t.id}>
                    {row}
                  </div>
                ) : (
                  <button
                    key={t.id}
                    className={cls + " hover:bg-card-hover"}
                    disabled={busy}
                    onClick={() => open(t.id)}
                  >
                    {row}
                  </button>
                );
              })}
      </Card>
      {!quick && (
        <p className="flex items-start gap-2 text-sm text-t2">
          <LockKeyhole className="shrink-0 mt-0.5" size={15} />
          Open a step to finish it here. Passwords and keys go directly to this
          dashboard, outside the AI conversation.
        </p>
      )}
      {editing && (
        <Sheet
          open
          title={title}
          width={530}
          onOpenChange={(v) => {
            if (!v) setPath([]);
          }}
          footer={
            <div className="flex gap-2">
              {next && (
                <Button
                  size="md"
                  className="flex-1 h-10"
                  variant="solid"
                  onClick={() => setPath([next.id])}
                >
                  Continue to {next.name} <ChevronRight size={14} />
                </Button>
              )}
              <Button
                size="md"
                className="flex-1 h-10"
                onClick={() => setPath((p) => p.slice(0, -1))}
              >
                {path.length > 1
                  ? "Back"
                  : quick
                    ? "Back to setup"
                    : "Back to plan"}
              </Button>
            </div>
          }
        >
          <div key={editing} className="grid grid-cols-1 gap-4 p-4">
            {saved.includes(editing) && (
              <p role="status" className="text-ok">
                Settings updated
              </p>
            )}
            {editor(
              editing,
              open,
              () => mark((ids) => [...ids, editing]),
              draft,
            )}
          </div>
        </Sheet>
      )}
    </Tooltip.Provider>
  );
}
