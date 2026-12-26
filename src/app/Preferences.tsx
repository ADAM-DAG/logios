import { WebNotifications } from "./WebNotifications";
import { FreeScout } from "./FreeScout";
import type { HistorySummary } from "@/lib/api";
import { Models, describe, type AI } from "./Models";
import {
  Activity,
  ArchiveRestore,
  AudioLines,
  Bell,
  SlidersHorizontal,
  CalendarClock,
  ChevronRight,
  Eye,
  EyeOff,
  Info,
  LayoutGrid,
  Smartphone,
  Terminal,
} from "lucide-react";
import { dashboardBeta, linuxBeta, macApp, selectedSection } from "@/lib/services";
import { useState, type ReactNode } from "react";
import { Button, Card } from "@/ui";
import { Widgets } from "@/features/home/Widgets";
export type Options = {
  history?: HistorySummary | null;
  dashboardOnly: boolean;
  schedule: { times: string[]; zone: string };
  push: boolean;
  serviceAlerts: boolean;
  cards: { id: string; name: string; visible: boolean }[];
  devices: number;
  widgets: number;
  reports: boolean;
  trusted: string | null;
  origin: string | null;
  n8nPort: number;
};
const sectionIcons = {
  writing: AudioLines,
  models: SlidersHorizontal,
  migration: ArchiveRestore,
  schedule: CalendarClock,
  widgets: LayoutGrid,
  phone: Smartphone,
  notifications: Bell,
  alerts: Activity,
  reports: Terminal,
  about: Info,
};
function Section({
  id,
  title,
  detail,
  children,
}: {
  id: keyof typeof sectionIcons;
  title: string;
  detail: string;
  children: ReactNode;
}) {
  const Icon = sectionIcons[id];
  return (
    <details
      id={"setting-" + id}
      className="group scroll-mb-24"
      open={selectedSection() === id}
      onToggle={({ currentTarget }) => {
        if (
          ["about", "notifications", "phone", "alerts"].includes(id) &&
          currentTarget.open
        )
          currentTarget.scrollIntoView({ block: "nearest" });
      }}
    >
      <summary className="flex items-center gap-3 px-4 py-4 cursor-pointer hover:bg-card-hover list-none [&::-webkit-details-marker]:hidden">
        <Icon size={19} strokeWidth={1.6} className="text-t2 shrink-0" />
        <span className="flex-1 min-w-0">
          <span className="block font-medium">{title}</span>
          <span className="block text-xs text-t2 truncate">{detail}</span>
        </span>
        <ChevronRight size={14} className="text-t2 group-open:rotate-90" />
      </summary>
      <div className="grid gap-3 px-4 pb-5 text-sm">{children}</div>
    </details>
  );
}
export function Preferences({
  options: o,
  ai,
  openService,
  change,
  refresh,
}: {
  options: Options;
  ai: AI;
  openService: (id: string) => void;
  change: (path: string, body?: object, method?: string) => Promise<any>;
  refresh: () => void;
}) {
  const [savingCard, setSavingCard] = useState(false);
  const [cardError, setCardError] = useState("");
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [alertError, setAlertError] = useState("");
  const [webStatus, setWebStatus] = useState("Browser and Home Screen alerts");
  const [times, update] = useState(o.schedule.times.join(", "));
  const [zone, setZone] = useState(
    o.schedule.times.length
      ? o.schedule.zone
      : Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const [message, tell] = useState("");
  const [push, status] = useState("");
  const field = "bg-bg w-full border border-line rounded-md p-2 mt-1 text-base";
  return (
    <>
      <h2 className="mb-4 text-xl font-medium tracking-tight">
        Personalize Logios
      </h2>
      <Card flush className="divide-y divide-line overflow-hidden">
        <Section
          id="models"
          title="AI defaults"
          detail={
            ai.models.length
              ? "Chat · " + describe(ai, ai.routes.chat) + " / Email · " + describe(ai, ai.routes.mail)
              : "Choose models for chat, photos and mail"
          }
        >
          <Models
            ai={ai}
            change={change}
            refresh={refresh}
            openService={openService}
          />
        </Section>
        {macApp && (
          <Section
            id="writing"
            title="Dictation & Typo Bouncer"
            detail="Mac shortcuts and model connections"
          >
            <p>
              Press <strong>⌃⇧Space</strong> to dictate. Mac only uses local
              Whisper. To use a speech server, connect it here, then select
              Dashboard dictation service in the Logios menu bar menu.
            </p>
            <div>
              <Button onClick={() => openService("speech")}>Dictation settings</Button>
            </div>
            <p>
              Select text and press <strong>⌃⌘G</strong> to proofread with Apple
              Intelligence. Review the changes before applying them. To send
              selections to another provider, connect it here and choose Writing
              Model in the menu bar. Proofreading resets to this Mac when you quit.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => openService("ollama")}>Ollama</Button>
              <Button onClick={() => openService("compatible")}>OpenAI-compatible</Button>
            </div>
            <p>
              Dashboard settings and pinned notes stay on this Mac. The app
              clears its local chat cache when you quit.
            </p>
          </Section>
        )}
        <Section
          id="migration"
          title="Import from FreeScout"
          detail={
            o.history
              ? o.history.total + " conversations in Mail → History"
              : "Bring over conversations, notes and files"
          }
        >
          {dashboardBeta ? (
            <p>
              FreeScout imports use the full Logios source ZIP on the Docker
              host. This dashboard keeps its own data separately.
            </p>
          ) : (
            <FreeScout
              history={o.history}
              dashboard={o.dashboardOnly}
              refresh={refresh}
            />
          )}
        </Section>
        <Section
          id="schedule"
          title="Daily briefings"
          detail={
            o.schedule.times.length
              ? o.schedule.times.join(" · ") + " · " + o.schedule.zone
              : "Off"
          }
        >
          <p>
            Get a summary of unread mail, waiting threads, tasks, pull requests
            and service health. Logios must be running at the scheduled time.
          </p>
          <label>
            Times, up to eight per day
            <input
              className={field}
              placeholder="08:00, 17:30"
              value={times}
              onChange={(e) => {
                update(e.target.value);
                tell("");
              }}
            />
          </label>
          <label>
            Time zone
            <input
              className={field}
              value={zone}
              onChange={(e) => {
                setZone(e.target.value);
                tell("");
              }}
            />
          </label>
          <div className="flex gap-3 items-center">
            <Button
              size="md"
              variant="solid"
              onClick={async () => {
                try {
                  await change(
                    "schedule",
                    {
                      times: times
                        .split(",")
                        .map((t) => t.trim())
                        .filter(Boolean),
                      zone,
                    },
                    "PUT",
                  );
                  tell("Saved");
                  refresh();
                } catch {
                  tell(
                    "Check your time zone and use 24-hour times like 08:00.",
                  );
                }
              }}
            >
              Save schedule
            </Button>
            <span role="status">
              {message || "Clear the times to turn off."}
            </span>
          </div>
        </Section>
        <Section
          id="widgets"
          title="Home widgets"
          detail={
            o.cards.length
              ? "Service cards and custom widgets"
              : "Show a note on your dashboard and iPhone"
          }
        >
          {o.cards.length > 0 && (
            <div className="grid gap-2 border-b border-line pb-3">
              <h3 className="font-medium">Service cards</h3>
              {o.cards.map((card) => (
                <div
                  key={card.id}
                  className="flex items-center justify-between gap-2"
                >
                  <span>{card.name}</span>
                  <Button
                    aria-label={
                      (card.visible ? "Hide " : "Show ") + card.name + " card"
                    }
                    disabled={savingCard}
                    onClick={async () => {
                      setSavingCard(true);
                      setCardError("");
                      try {
                        await change(
                          "home/connections/" + card.id,
                          { visible: !card.visible },
                          "PUT",
                        );
                        await refresh();
                      } catch {
                        setCardError(
                          "Could not save your Home layout. Try again.",
                        );
                      } finally {
                        setSavingCard(false);
                      }
                    }}
                  >
                    {card.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                  </Button>
                </div>
              ))}
              {cardError && (
                <p role="alert" className="text-warn">
                  {cardError}
                </p>
              )}
            </div>
          )}
          <Widgets edit />
        </Section>
        <Section
          id="notifications"
          title="Web notifications"
          detail={webStatus}
        >
          <WebNotifications onStatus={setWebStatus} />
        </Section>
        <Section
          id="alerts"
          title="Service alerts"
          detail={
            o.serviceAlerts
              ? "On · checks every two minutes"
              : "Off · outages and recovery"
          }
        >
          <p>
            Check connected services every two minutes while a browser or iPhone
            is registered. Get one alert after two failed checks and another
            when the service responds again. Missing or overdue Restic reports
            also trigger alerts.
          </p>
          <div>
            <Button
              disabled={savingAlerts}
              onClick={async () => {
                setSavingAlerts(true);
                setAlertError("");
                try {
                  await change(
                    "service-alerts",
                    { enabled: !o.serviceAlerts },
                    "PUT",
                  );
                  await refresh();
                } catch {
                  setAlertError(
                    "Could not save your alert settings. Try again.",
                  );
                } finally {
                  setSavingAlerts(false);
                }
              }}
            >
              {o.serviceAlerts
                ? "Turn off service alerts"
                : "Turn on service alerts"}
            </Button>
          </div>
          {alertError && (
            <p role="alert" className="text-warn">
              {alertError}
            </p>
          )}
        </Section>
        <Section
          id="phone"
          title="iPhone app"
          detail={
            dashboardBeta
              ? "Requires a private server"
              : o.push
                ? o.devices + " phones · " + o.widgets + " widget subscriptions"
                : "Pair your phone · Apple push is off"
          }
        >
          {dashboardBeta ? (
            <p>
              This dashboard runs only on this computer. To pair an iPhone, use
              the full source ZIP to set up a private HTTPS server and build the
              iOS app.
            </p>
          ) : (
            <>
              <p>
                Build the app in apps/ios with your signing team. In the app,
                enter your private HTTPS address and the access key from{" "}
                <code>python3 logios.py key</code>.
              </p>
              <p>
                {o.trusted
                  ? "A phone is trusted for sending mail."
                  : "To enable sending, compare the ID on your phone before running python3 logios.py trust --phone PHONE_ID."}
              </p>
              {!o.push && (
                <p>
                  For native alerts, widgets and Live Activities, use your own
                  Apple signing team and APNs key. Follow apps/ios/README.md.
                  Web notifications work without these credentials.
                </p>
              )}
              <div>
                <Button
                  disabled={!o.push || !o.devices}
                  onClick={async () => {
                    try {
                      const result = await change("push/test");
                      status(
                        "Apple accepted " +
                          result.sent +
                          " of " +
                          o.devices +
                          " alerts.",
                      );
                    } catch {
                      status("Could not send test.");
                    }
                  }}
                >
                  Send iPhone test
                </Button>
              </div>
              <p role="status">{push}</p>
            </>
          )}
        </Section>
        <Section
          id="reports"
          title="Usage & machines"
          detail={o.reports ? "Local reports enabled" : "Connect a T3 host"}
        >
          {dashboardBeta ? (
            <p>
              Local T3 reports are optional. To include project names, thread
              titles and usage, quit Logios and run{" "}
              <code>
                LOGIOS_T3_DIR="$HOME/.t3"{" "}
                {macApp
                  ? "./Logios.app/Contents/MacOS/Logios"
                  : linuxBeta ? "sh start.sh" : 'bash "Start Logios.command"'}
              </code>{" "}
              from the beta folder. Launch normally to turn them off.
            </p>
          ) : (
            <p>
              To share usage and limits with Docker, follow the host report
              instructions in the README. Run{" "}
              <code>logios report --watch</code> on your T3 machine.
              Add <code>--tailscale</code> to include visible devices.
            </p>
          )}
        </Section>
        <Section id="about" title="About Logios" detail="Created by ADAM DAG">
          <p>
            The Logios platform uses the Apache License 2.0. Dictation tools use
            the MIT License. Other components have their own terms.
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {[
              ["License", "/license.txt"],
              ["Credits", "/notice.txt"],
              ["Third-party notices", "/third-party.txt"],
              ["Web dependencies", "/dependencies.txt"],
            ].map(([label, href]) => (
              <a
                key={href}
                className="underline underline-offset-4"
                href={href}
                target="_blank"
                rel="noreferrer"
              >
                {label}
              </a>
            ))}
          </div>
        </Section>
      </Card>
    </>
  );
}
