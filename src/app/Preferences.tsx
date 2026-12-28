import { MacSettingsLink } from "./MacSettingsLink";
import { Access } from "@/features/chat/Access";
import { WebNotifications } from "./WebNotifications";
import { FreeScout } from "./FreeScout";
import type { HistorySummary } from "@/lib/api";
import { Models, describe, type AI } from "./Models";
import {
  Activity,
  ShieldCheck,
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
import {
  dashboardBeta,
  linuxBeta,
  macApp,
  macSettings,
  selectedSection,
} from "@/lib/services";
import { createContext, useContext, useState, type ReactNode } from "react";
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
  access: ShieldCheck,
  migration: ArchiveRestore,
  schedule: CalendarClock,
  widgets: LayoutGrid,
  phone: Smartphone,
  notifications: Bell,
  alerts: Activity,
  reports: Terminal,
  about: Info,
};
const FocusedSection = createContext<string | undefined>(undefined);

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
  const focus = useContext(FocusedSection);
  if (focus === "preferences") {
    if (["models", "access", "writing"].includes(id)) return null;
  } else if (focus) {
    if (focus !== id && !(focus === "notifications" && id === "alerts"))
      return null;
    return (
      <section className="grid gap-3 p-4 text-sm min-w-0">
        {focus === "notifications" && (
          <h3 className="font-medium text-base">{title}</h3>
        )}
        {children}
      </section>
    );
  }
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
      <summary className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-card-hover list-none [&::-webkit-details-marker]:hidden">
        <Icon size={19} strokeWidth={1.6} className="text-t2 shrink-0" />
        <span className="flex-1 min-w-0">
          <span className="block font-medium">{title}</span>
          {detail && (
            <span className="block text-xs text-t2 truncate">{detail}</span>
          )}
        </span>
        <ChevronRight size={14} className="text-t2 group-open:rotate-90" />
      </summary>
      <div className="grid gap-3 px-4 pb-5 text-sm">{children}</div>
    </details>
  );
}
export function Preferences({
  focus,
  task,
  provider,
  options: o,
  initialTime,
  ai,
  openService,
  change,
  refresh,
}: {
  focus?: string;
  task?: "chat" | "mail";
  provider?: string;
  options: Options;
  initialTime?: string;
  ai: AI;
  openService: (id: string) => void;
  change: (path: string, body?: object, method?: string) => Promise<any>;
  refresh: () => void;
}) {
  const [savingCard, setSavingCard] = useState(false);
  const [cardError, setCardError] = useState("");
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [alertError, setAlertError] = useState("");
  const browserNeeded =
    (macApp || macSettings) &&
    !(
      "PushManager" in window &&
      "Notification" in window &&
      "serviceWorker" in navigator
    );
  const [webStatus, setWebStatus] = useState("Browser and Home Screen alerts");
  const [times, update] = useState(initialTime ?? o.schedule.times.join(", "));
  const [zone, setZone] = useState(
    o.schedule.times.length
      ? o.schedule.zone
      : Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const [message, tell] = useState("");
  const [push, status] = useState("");
  const field = "bg-bg w-full border border-line rounded-md p-2 mt-1 text-base";
  return (
    <FocusedSection.Provider value={focus}>
      {(!focus ||
        (macSettings &&
          ["models", "access", "preferences"].includes(focus))) && (
        <h2 className="mb-4 text-xl font-medium tracking-tight">
          {focus === "preferences"
            ? "Preferences"
            : focus === "models"
              ? "AI defaults"
              : focus === "access"
                ? "Chat access"
                : "Personalize Logios"}
        </h2>
      )}
      <Card flush className="divide-y divide-line overflow-hidden">
        <Section
          id="models"
          title="AI defaults"
          detail={
            ai.models.length
              ? "Chat · " +
                describe(ai, ai.routes.chat) +
                " / Email · " +
                describe(ai, ai.routes.mail)
              : "Connect a model"
          }
        >
          <Models
            task={task}
            provider={provider}
            ai={ai}
            change={change}
            refresh={refresh}
            openService={openService}
          />
        </Section>
        <Section
          id="access"
          title="Chat access"
          detail="Mail, machines and actions"
        >
          <Access />
        </Section>
        {macApp && (
          <Section
            id="writing"
            title="Dictation & Typo Bouncer"
            detail="Mac shortcuts and speech"
          >
            <div className="grid gap-2">
              <strong>Dictate on this Mac</strong>
              <p className="text-t2">
                Choose a shortcut and microphone in Mac Settings. Connect a
                dashboard speech service here if you want to use one.
              </p>
              <Button
                className="justify-self-start"
                onClick={() => openService("speech")}
              >
                Dictation settings
              </Button>
              <div>
                <MacSettingsLink />
              </div>
              <details>
                <summary className="text-t2 cursor-pointer">
                  Install local Whisper
                </summary>
                <ol className="grid gap-2 pl-4 mt-2 list-decimal [overflow-wrap:anywhere]">
                  <li>
                    Use{" "}
                    <a
                      className="underline"
                      target="_blank"
                      rel="noreferrer"
                      href="https://brew.sh/"
                    >
                      Homebrew
                    </a>{" "}
                    in Terminal to run <code>brew install whisper-cpp</code>.
                  </li>
                  <li>
                    Download{" "}
                    <a
                      className="underline"
                      href="https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-small.bin"
                      target="_blank"
                      rel="noreferrer"
                    >
                      ggml-small.bin
                    </a>{" "}
                    (about 466 MB).
                  </li>
                  <li>
                    Create <code>~/.cache/whisper</code> and put the file there.
                    Choose Mac only and try a recording.
                  </li>
                </ol>
              </details>
            </div>
            <div className="grid gap-2 border-t border-line pt-3">
              <strong>Proofread a selection</strong>
              <p className="text-t2">
                Select text, then review the changes. Choose Apple Intelligence
                or a connected model in Writing Model. Quitting resets this to
                your Mac.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => openService("ollama")}>Ollama</Button>
                <Button onClick={() => openService("compatible")}>
                  OpenAI-compatible
                </Button>
                {ai.plan && (
                  <Button onClick={() => openService("models")}>ChatGPT</Button>
                )}
              </div>
            </div>
          </Section>
        )}
        <Section
          id="migration"
          title="Import from FreeScout"
          detail={
            o.history
              ? o.history.total + " conversations in Mail → History"
              : ""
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
              : "Create and arrange widgets with AI"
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
          <Widgets edit defaults={ai} refresh={refresh} />
        </Section>
        <Section
          id="notifications"
          title="Web notifications"
          detail={browserNeeded ? "Requires a supported browser" : webStatus}
        >
          {browserNeeded ? (
            <div className="grid gap-2">
              <p>
                Web alerts need a supported browser. This Mac window can’t
                receive them.
              </p>
              <p className="text-t2">
                Use a private HTTPS dashboard in Safari. Open Settings → Web
                notifications, enable this device and send a web test.
              </p>
            </div>
          ) : (
            <WebNotifications onStatus={setWebStatus} />
          )}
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
            Register a browser or iPhone for outage and recovery alerts. Two
            failed checks or an overdue backup trigger a notification.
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
                  : linuxBeta
                    ? "sh start.sh"
                    : 'bash "Start Logios.command"'}
              </code>{" "}
              from the beta folder. Launch normally to turn them off.
            </p>
          ) : (
            <p>
              To share usage and limits with Docker, follow the host report
              instructions in the README. Run <code>logios report --watch</code>{" "}
              on your T3 machine. Add <code>--tailscale</code> to include
              visible devices.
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
    </FocusedSection.Provider>
  );
}
