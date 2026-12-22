import { useState, type ReactNode } from "react";
import { Button, Card } from "@/ui";
import { Widgets } from "@/features/home/Widgets";
export type Options = {
  schedule: { times: string[]; zone: string };
  push: boolean;
  devices: number;
  widgets: number;
  reports: boolean;
  trusted: string | null;
  origin: string | null;
  n8nPort: number;
};
function Section({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string;
  children: ReactNode;
}) {
  return (
    <details className="px-4">
      <summary className="py-4 cursor-pointer font-medium">
        {title}
        <span className="block pl-5 text-t3 text-xs font-normal">{detail}</span>
      </summary>
      <div className="grid gap-3 pb-5 text-sm">{children}</div>
    </details>
  );
}
export function Preferences({
  options: o,
  change,
  refresh,
}: {
  options: Options;
  change: (path: string, body?: object, method?: string) => Promise<any>;
  refresh: () => void;
}) {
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
      <h2 className="mt-7 mb-3 text-lg font-medium">Personalize Logios</h2>
      <Card flush className="divide-y divide-line">
        <Section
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
              onChange={(e) => update(e.target.value)}
            />
          </label>
          <label>
            Time zone
            <input
              className={field}
              value={zone}
              onChange={(e) => setZone(e.target.value)}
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
          title="Home widgets"
          detail="Show a note on your dashboard and iPhone"
        >
          <Widgets edit />
        </Section>
        <Section
          title="iPhone & notifications"
          detail={
            o.push
              ? o.devices + " phones · " + o.widgets + " widget subscriptions"
              : "Apple push is off"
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
              Enable push with your own Apple credentials. Follow
              apps/ios/README.md to provision the server and allow notifications
              on your phone.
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
              Send test notification
            </Button>
          </div>
          <p role="status">{push}</p>
        </Section>
        <Section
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
      </Card>
    </>
  );
}
