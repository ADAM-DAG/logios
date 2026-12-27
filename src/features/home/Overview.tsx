import {
  ArrowUpRight,
  PenLine,
  FileText,
  SlidersVertical,
  CalendarClock,
  ChevronRight,
  LayoutGrid,
  Mail,
  Sparkles,
  RefreshCw,
  SlidersHorizontal,
  Terminal,
} from "lucide-react";
import { useMedia } from "@/lib/media";
import { useStore } from "@/lib/store";
import { icons, dashboardBeta, settings, setupWithAI } from "@/lib/services";
import { Card, CardHeader, Button, IconButton, Tip, AsciiMark } from "@/ui";
import { useNow } from "./useNow";

export function Day({
  editing,
  toggle,
}: {
  editing: boolean;
  toggle: () => void;
}) {
  const now = useNow(),
    refresh = useStore((s) => s.refresh),
    busy = useStore((s) => s.refreshing);
  const last = useStore((s) => s.lastSync);
  const failed = useStore((s) => s.syncError);
  const today = new Date(now);
  const compact = useMedia("(max-width: 375px)");
  return (
    <div className="flex items-center justify-between gap-2 pb-1">
      <h1 className="text-2xl tracking-tight font-medium max-sm:text-xl">
        {today.toLocaleDateString("en-GB", {
          weekday: compact ? "short" : "long",
          day: "numeric",
          month: compact ? "short" : "long",
        })}
      </h1>
      <div className="flex shrink-0 items-center gap-2 text-xs text-t2">
        {last && !failed && (
          <span className="max-sm:hidden">
            Checked{" "}
            {new Date(last).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            })}
          </span>
        )}
        <IconButton
          label="Refresh dashboard"
          disabled={busy}
          onClick={() => void refresh(true)}
        >
          <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
        </IconButton>
        {editing ? (
          <Button variant="solid" onClick={toggle}>
            Done
          </Button>
        ) : (
          <IconButton label="Customize Home" onClick={toggle}>
            <SlidersHorizontal size={16} />
          </IconButton>
        )}
      </div>
    </div>
  );
}

export function Stack() {
  const overview = useStore((s) => s.overview);
  const stale = useStore((s) => s.syncError);
  if (!overview) return null;
  const { services, samples, n8nPort } = overview;
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  const editor = n8nPort && local ? "http://localhost:" + n8nPort : null;
  const up = services.filter((s) => s.status === "up" && !s.partial).length;
  return (
    <Card
      role="region"
      aria-label="Service health"
      flush
      className="overflow-hidden"
    >
      <CardHeader
        title="Services"
        count={
          services.length
            ? up + " / " + services.length + " reachable"
            : undefined
        }
        className="mx-5 mt-5 mb-2"
        action={
          <Button variant="ghost" className="-mr-2" onClick={() => settings()}>
            Manage <ChevronRight size={13} />
          </Button>
        }
      />
      <div className="divide-y divide-line">
        {overview.apps?.map((app) => {
          const Icon = icons[app.id];
          const link = local && app.url;
          return (
            <div key={app.id} className="flex items-center gap-3 px-5 py-3">
              <Icon size={18} strokeWidth={1.6} className="text-t2 shrink-0" />
              <button
                className="flex-1 min-w-0 text-left"
                onClick={() => settings(app.id)}
              >
                <span className="block font-medium">{app.name}</span>
                <span className="block text-xs text-t2">
                  {app.latest
                    ? (app.volumes ? "Stack backup · " : "Dashboard only · ") +
                      new Date(app.latest).toLocaleString()
                    : app.id === "restic"
                      ? "Ready for a stack backup"
                      : "Installed with Logios"}
                </span>
              </button>
              {link ? (
                <a
                  aria-label={"Launch " + app.name}
                  className="text-sm text-t2 hover:text-t1 inline-flex items-center gap-1 py-2"
                  href={link}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open <ArrowUpRight size={14} />
                </a>
              ) : (
                <Button variant="ghost" onClick={() => settings(app.id)}>
                  Manage
                </Button>
              )}
            </div>
          );
        })}
        {services.length === 0 && !overview.apps?.length && (
          <div className="flex items-center gap-6 px-5 pb-5 pt-1">
            <div className="flex-1">
              <p className="text-xl font-medium tracking-tight">
                Your dashboard is running
              </p>
              <p className="mt-1 mb-4 text-sm text-t2">
                {dashboardBeta
                  ? "Pin a quick note below or connect a service you already use."
                  : "Connect an existing service or reopen setup to run one with Docker."}
              </p>
              <Button variant="solid" size="md" onClick={() => settings()}>
                Connect a service
              </Button>
            </div>
            <AsciiMark
              rows={14}
              className="text-[8px] text-t2 max-sm:hidden"
              decode={false}
            />
          </div>
        )}
        {services.map((service) => {
          const launch =
            service.id === "n8n" ? editor : local && service.launchUrl;
          const Icon = icons[service.id] || icons.custom;
          const history = samples.filter((t) => service.id in t.up).slice(-22);
          const summary =
            history.filter((t) => t.up[service.id]).length +
            " of " +
            history.length +
            " recent checks passed";
          return (
            <div
              key={service.id}
              className="flex items-center gap-2 pr-4 hover:bg-card-hover"
            >
              <button
                className="flex items-center gap-3 grow min-w-0 pl-5 py-3.5 text-left"
                onClick={() => settings(service.id)}
              >
                <Icon
                  className="shrink-0 text-t2"
                  size={18}
                  strokeWidth={1.6}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {service.name}
                  </span>
                  <span className="block truncate text-xs text-t2">
                    {service.detail}
                  </span>
                </span>
                {history.length > 1 && (
                  <Tip label={summary}>
                    <span
                      className="flex items-center gap-[2px] @max-[559px]:hidden"
                      aria-label={summary}
                    >
                      {history.map((sample) => (
                        <span
                          key={sample.at}
                          className={
                            "h-4 w-[3px] rounded-sm " +
                            (sample.up[service.id] ? "bg-t3" : "bg-warn")
                          }
                        />
                      ))}
                    </span>
                  </Tip>
                )}
                <span className="flex items-center justify-end gap-2 text-xs tabular-nums text-t2 min-w-16">
                  <span
                    className={
                      "size-1.5 rounded-full " +
                      (stale
                        ? "bg-t3"
                        : service.status === "down" || service.partial
                          ? "bg-warn"
                          : "bg-ok")
                    }
                  />
                  {stale
                    ? "Stale"
                    : service.partial
                      ? "Partial"
                      : service.status === "down"
                        ? "Offline"
                        : service.latencyMs != null
                          ? service.latencyMs + " ms"
                          : "Online"}
                </span>
                {!launch && (
                  <ChevronRight className="shrink-0 text-t3" size={14} />
                )}
              </button>
              {launch ? (
                <a
                  className="p-1 text-t2 hover:text-t1"
                  target="_blank"
                  rel="noreferrer"
                  aria-label={
                    service.id === "n8n" ? "Open n8n" : "Launch " + service.name
                  }
                  href={launch}
                >
                  <ArrowUpRight size={16} />
                </a>
              ) : null}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export function Shortcuts({ createWidget }: { createWidget: () => void }) {
  const o = useStore((s) => s.overview);
  const go = useStore((s) => s.go);
  if (!o) return null;
  const mail = o.services.some((s) => s.id === "mail");
  const rows = [
    ...(mail && o.mailDesk
      ? [
          {
            icon: PenLine,
            title: "Compose email",
            action: () => go("mail", "compose"),
          },
          {
            icon: FileText,
            title: "Review saved drafts",
            action: () => go("mail", "drafts"),
          },
          {
            icon: SlidersVertical,
            title: "Inbox automation",
            action: () => go("mail", "automation"),
          },
        ]
      : !mail
        ? [
            {
              icon: Mail,
              title: "Add an inbox",
              action: () => settings("mail"),
            },
          ]
        : []),
    { icon: LayoutGrid, title: "Create a widget", action: createWidget },
    ...(o.schedule.times.length
      ? []
      : [
          {
            icon: CalendarClock,
            title: "Schedule a briefing",
            action: () => settings("schedule"),
          },
        ]),
    ...(!o.chatRoute || o.chatRoute === "off"
      ? [{ icon: Sparkles, title: "Set up AI", action: () => setupWithAI() }]
      : []),
  ];
  return (
    <Card flush>
      <CardHeader title="Shortcuts" className="mx-5 mt-5 mb-2" />
      <div className="pb-2">
        {rows.map(({ title, icon: Icon, action }) => (
          <button
            key={title}
            className="w-full flex items-center gap-3 px-5 py-3 hover:bg-card-hover text-sm"
            onClick={action}
          >
            <Icon size={16} strokeWidth={1.6} className="text-t2" />
            {title}
            <ChevronRight size={14} className="text-t3 ml-auto" />
          </button>
        ))}
      </div>
    </Card>
  );
}

export function Connect({ mail = false }: { mail?: boolean }) {
  const Icon = mail ? Mail : Terminal;
  return (
    <div className="flex flex-col items-center text-center max-w-sm mx-auto px-6 py-12">
      <Icon className="text-t2 mb-4" size={28} strokeWidth={1.5} />
      <h2 className="font-medium text-xl">
        {mail ? "Connect your inbox" : "Connect T3 Code"}
      </h2>
      <p className="mt-2 text-t2 mb-5">
        {mail
          ? "Read recent messages and prepare replies. Your mail flags stay unchanged."
          : "See active threads, usage and plan limits from your own machine."}
      </p>
      <Button
        size="md"
        variant="solid"
        onClick={() => settings(mail ? "mail" : "reports")}
      >
        {mail ? "Add an inbox" : "Set up reports"}
        <ChevronRight size={14} />
      </Button>
      {mail && (
        <Button
          size="md"
          className="mt-2"
          onClick={() =>
            setupWithAI({
              goal: "Connect my inbox and help me summarize email and draft replies.",
            })
          }
        >
          Set up mail with AI
        </Button>
      )}
      {mail && (
        <Button
          variant="ghost"
          className="mt-3"
          onClick={() => settings("migration")}
        >
          Import from FreeScout
        </Button>
      )}
    </div>
  );
}
