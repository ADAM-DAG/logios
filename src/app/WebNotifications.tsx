import { useEffect, useState } from "react";
import { Button } from "@/ui";

const installed =
  matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone;
const appleMobile =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const requirement = !window.isSecureContext
  ? "Open Logios over private HTTPS to enable notifications."
  : appleMobile && !installed
    ? "On iOS 16.4 or newer, open Logios in Safari, tap Share → Add to Home Screen, then open Logios from its icon and return here."
    : !(
          "serviceWorker" in navigator &&
          "PushManager" in window &&
          "Notification" in window
        )
      ? "This browser doesn’t support Web Push. Try a current browser outside private mode."
      : "";

type Config = { publicKey: string; enabled: boolean; count: number };

class PushError extends Error {}

async function request(path = "", method = "GET", body?: object) {
  const response = await fetch("/api/push/web" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    if ([400, 409].includes(response.status))
      throw new PushError((await response.json()).error);
    throw new Error("Push unavailable");
  }
  return response.json();
}

export async function clearBrowserPush() {
  if (!("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration("/");
  if (!reg?.active?.scriptURL.endsWith("/push-worker.js")) return;
  await (await reg.pushManager?.getSubscription())?.unsubscribe();
  for (const item of await reg.getNotifications()) item.close();
}

export function WebNotifications({
  onStatus,
}: {
  onStatus: (status: string) => void;
}) {
  const [config, setConfig] = useState<Config>();
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (appleMobile && !installed) onStatus("Add Logios to your Home Screen");
    else if (blocked) onStatus("Blocked on this device");
    else if (config)
      onStatus(config.enabled ? "On for this device" : "Off for this device");
  }, [config, blocked, onStatus]);

  useEffect(() => {
    if (requirement) return;
    let active = true;
    async function init() {
      setMessage("");
      await navigator.serviceWorker.register("/push-worker.js", { scope: "/" });
      const reg = await navigator.serviceWorker.ready;
      const [sub, data] = await Promise.all([
        reg.pushManager.getSubscription(),
        request(),
      ]);
      if (!active) return;
      // When the browser has discarded its endpoint, drop the stale server entry too.
      if (data.enabled && !sub) await request("", "DELETE");
      if (!active) return;
      setBlocked(Notification.permission === "denied");
      setConfig({ ...data, enabled: data.enabled && !!sub });
      setRegistration(reg);
    }
    init().catch(() => {
      if (active) setMessage("Couldn’t load web notifications.");
    });
    return () => {
      active = false;
    };
  }, [retry]);

  async function action(kind: "enable" | "disable" | "test") {
    if (!config || !registration || busy) return;
    setBusy(true);
    setMessage("");
    try {
      if (kind === "enable") {
        // Subscribe directly on the tap so Safari retains the user gesture.
        const sub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: Uint8Array.from(
            atob(config.publicKey.replaceAll("-", "+").replaceAll("_", "/")),
            (c) => c.charCodeAt(0),
          ),
        });
        await request("", "PUT", {
          subscription: sub.toJSON(),
          publicKey: config.publicKey,
        });
        setConfig({ ...config, enabled: true });
        setMessage("Web notifications are on.");
      } else if (kind === "disable") {
        await request("", "DELETE");
        setConfig({ ...config, enabled: false });
        await clearBrowserPush();
        setMessage("Web notifications are off.");
      } else {
        const { accepted } = await request("/test", "POST");
        setMessage(
          accepted
            ? "Push service accepted the test. Check this device."
            : "Test failed. Turn notifications off and on to reconnect.",
        );
      }
    } catch (error) {
      if (Notification.permission === "denied") setBlocked(true);
      else if (error instanceof PushError) setMessage(error.message);
      else if (
        error instanceof DOMException &&
        error.name === "InvalidStateError"
      ) {
        await clearBrowserPush().catch(() => {});
        setMessage("The server key changed. Enable notifications again.");
      } else
        setMessage(
          "Couldn’t complete that request. Check the connection and notification permission.",
        );
    } finally {
      setBusy(false);
    }
  }

  if (requirement) return <p>{requirement}</p>;
  return (
    <>
      <p>
        Get alerts for new mail, briefings and failed workflows. Mail subjects
        and messages stay off the lock screen.
      </p>
      {!installed && !appleMobile && (
        <p className="text-t2">
          To install Logios, use your browser’s Install or Add to Dock option.
        </p>
      )}
      {blocked && (
        <p className="text-warn">
          Notifications are blocked. Allow them for Logios in your browser or
          device settings, then reopen the app.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {config?.enabled ? (
          <>
            <Button disabled={busy || blocked} onClick={() => action("test")}>
              Send web test
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => action("disable")}
            >
              Turn off on this device
            </Button>
          </>
        ) : !registration && message ? (
          <Button onClick={() => setRetry(retry + 1)}>Try again</Button>
        ) : (
          <Button
            variant="solid"
            disabled={busy || blocked || !registration}
            onClick={() => action("enable")}
          >
            {busy ? "Connecting…" : "Enable on this device"}
          </Button>
        )}
      </div>
      {message && (
        <p className="text-t2" role="status">
          {message}
        </p>
      )}
    </>
  );
}
