import { WebNotifications } from "./WebNotifications";
import { FreeScout } from "./FreeScout";
import type { HistorySummary } from "@/lib/api";
import { Models, describe, type AI } from "./Models";
import {
  ArchiveRestore,
  Bell,
  SlidersHorizontal,
  CalendarClock,
  ChevronRight,
  Info,
  LayoutGrid,
  Smartphone,
  Terminal,
} from "lucide-react";
import { selectedSection } from "@/lib/services";
import { useState, type ReactNode } from "react";
import { Button, Card } from "@/ui";
import { Widgets } from "@/features/home/Widgets";
export type Options = {
  history?: HistorySummary | null;
  dashboardOnly: boolean;
  schedule: { times: string[]; zone: string };
  push: boolean;
  devices: number;
  widgets: number;
  reports: boolean;
  trusted: string | null;
  origin: string | null;
  n8nPort: number;
};
const sectionIcons = {
  models: SlidersHorizontal,
  migration: ArchiveRestore,
  schedule: CalendarClock,
  widgets: LayoutGrid,
  phone: Smartphone,
  notifications: Bell,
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
      open={selectedSection === id}
      onToggle={({ currentTarget }) => {
        if (
          ["about", "notifications", "phone"].includes(id) &&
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
  change,
  refresh,
}: {
  options: Options;
  ai: AI;
  change: (path: string, body?: object, method?: string) => Promise<any>;
  refresh: () => void;
}) {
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
              ? "Chat · " + describe(ai, ai.routes.chat)
              : "Choose models for chat, photos and mail"
          }
        >
          <Models ai={ai} change={change} refresh={refresh} />
        </Section>
        <Section
          id="migration"
          title="Import from FreeScout"
          detail={
            o.history
              ? o.history.total + " conversations in Mail → History"
              : "Bring over conversations, notes and files"
          }
        >
          <FreeScout
            history={o.history}
            dashboard={o.dashboardOnly}
            refresh={refresh}
          />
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
            Get a summary of unread mail, waiting threads and offline services.
            Logios must be running at the scheduled time.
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
          detail="Show a note on your dashboard and iPhone"
        >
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
          id="phone"
          title="iPhone app"
          detail={
            o.push
              ? o.devices + " phones · " + o.widgets + " widget subscriptions"
              : "Pair your phone · Apple push is off"
          }
        >
          <p>
            Build the app in apps/ios with your signing team. In the app, enter
            your private HTTPS address and the access key from{" "}
            <code>python3 logios.py key</code>.
          </p>
          <p>
            {o.trusted
              ? "A phone is trusted for sending mail."
              : "To enable sending, compare the ID on your phone before running python3 logios.py trust --phone PHONE_ID."}
          </p>
          {!o.push && (
            <p>
              For native alerts, widgets and Live Activities, use your own Apple
              signing team and APNs key. Follow apps/ios/README.md. Web
              notifications work without these credentials.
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
        </Section>
        <Section
          id="reports"
          title="Usage & machines"
          detail={o.reports ? "Local reports enabled" : "Connect a T3 host"}
        >
          <p>
            To share usage and limits with Docker, follow the host report
            instructions in the README. Run{" "}
            <code>node server/report.mjs --watch</code> on your T3 machine. Add{" "}
            <code>--tailscale</code> to include visible devices.
          </p>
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
