import { speechForm } from "@/lib/speech";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AudioLines,
  ChevronRight,
  Download,
  RefreshCw,
  Server,
} from "lucide-react";
import { Button } from "@/ui";
import { macApp, macSettings, revealSettings } from "@/lib/services";
import type { IntegrationItem } from "./Integration";
import { machineBridge, Machines } from "./Machines";
import { validHost } from "./agentPlan";
import { Command } from "./SetupArt";

const errors: Record<string, string> = {
  unavailable:
    "Couldn’t find the running private Logios installation. Reconnect in Machines, then try again.",
  download:
    "Couldn’t start Whisper. Check Docker, disk space and the server’s internet connection, then retry.",
  model:
    "Whisper couldn’t load the model. Check the server’s connection to Hugging Face, then retry.",
  dashboard:
    "Whisper started but the dashboard didn’t respond. Reconnect in Machines and check its status.",
  error:
    "Couldn’t reach the installer. Check your SSH connection and try again.",
};

export function SpeechSetup({
  item,
  host,
  refresh,
  children,
}: {
  item: IntegrationItem;
  host?: string;
  refresh: () => Promise<void>;
  children: ReactNode;
}) {
  const active = item.status === "up";
  const custom = item.status !== "unknown" && !item.managed;
  const native = item.docker && navigator.userAgent.includes("LogiosServer/1");
  const [installing, setInstalling] = useState(false);
  const [working, setWorking] = useState("");
  const [error, fail] = useState("");
  const [text, setText] = useState("");
  const audio = useRef<HTMLInputElement>(null);
  const busy = installing || !!working;

  useEffect(() => {
    if (!native) return;
    function done(event: Event) {
      const result = (event as CustomEvent<string>).detail;
      setInstalling(false);
      if (result === "ready") void refresh();
      else fail(errors[result] ?? errors.error);
    }
    window.addEventListener("logios:dictation", done);
    setInstalling(window.prompt("Logios Dictation", "status") === "busy");
    return () => window.removeEventListener("logios:dictation", done);
  }, [native, refresh]);

  async function openServer() {
    if (!host) return;
    setWorking("open");
    fail("");
    try {
      const result = await machineBridge()?.postMessage({
        action: "openStack",
        target: "ssh",
        value: host,
        starter: "no",
        section: "speech",
      });
      if (result?.state !== "opened") fail(result?.error ?? errors.error);
    } catch {
      fail(errors.error);
    } finally {
      setWorking("");
    }
  }

  async function test(file: File) {
    fail("");
    setText("");
    if (file.size > 9_000_000) return fail("Choose an audio clip under 9 MB.");
    setWorking("test");
    try {
      const body = speechForm(file);
      const response = await fetch("/api/transcribe", { method: "POST", body });
      const result = await response.json();
      if (!response.ok || !result.text)
        fail(result.error || "No speech detected. Try a different clip.");
      else setText(result.text);
    } catch {
      fail(
        "Couldn’t transcribe that clip. Check the connection and try again.",
      );
    } finally {
      setWorking("");
    }
  }

  return (
    <>
      {active ? (
        <>
          <p className="text-t2">
            Record a note on Home or attach audio in Ask.{" "}
            {item.managed
              ? "Whisper processes audio on this server."
              : "Audio goes to your connected speech service."}
          </p>
          {macSettings && (
            <div>
              <Button
                size="md"
                variant="solid"
                onClick={() => revealSettings("dictation")}
              >
                <AudioLines size={16} /> Test dictation &amp; edit shortcut
              </Button>
            </div>
          )}
          <input
            hidden
            ref={audio}
            type="file"
            accept="audio/*"
            aria-label="Test audio clip"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void test(file);
            }}
          />
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="md"
              disabled={busy}
              onClick={() => audio.current?.click()}
            >
              {working === "test" ? "Transcribing…" : "Test with audio file"}
            </Button>
            <span className="text-xs text-t2">Preview only · Under 9 MB</span>
          </div>
          {text && (
            <p
              role="status"
              className="rounded-lg bg-bg p-3 break-words select-text"
            >
              {text}
            </p>
          )}
        </>
      ) : custom ? (
        <p className="text-t2">
          Your speech service isn’t responding. Check its address and API key
          below.
        </p>
      ) : item.docker ? (
        <>
          <p className="text-t2">
            {item.managed
              ? "Whisper is installed but isn’t responding. Restart it to restore dictation."
              : "Turn speech into text in Ask and on Home. Whisper runs privately on this server."}
          </p>
          {native ? (
            <>
              <div className="flex gap-2 flex-wrap">
                <Button
                  size="md"
                  variant="solid"
                  disabled={busy}
                  onClick={() => {
                    fail("");
                    setInstalling(
                      window.prompt("Logios Dictation", "install") === "busy",
                    );
                  }}
                >
                  {installing ? (
                    <RefreshCw size={15} className="animate-spin" />
                  ) : item.managed ? (
                    <RefreshCw size={15} />
                  ) : (
                    <Download size={15} />
                  )}
                  {installing
                    ? "Setting up Whisper…"
                    : item.managed
                      ? "Start dictation"
                      : "Install on this server"}
                </Button>
                {item.managed && (
                  <Button disabled={busy} onClick={() => void refresh()}>
                    Check again
                  </Button>
                )}
              </div>
              <p className="text-xs text-t2" role="status">
                {installing
                  ? "Downloading and checking the model. Keep Logios open. This may take a few minutes."
                  : "Downloads the model and briefly restarts the dashboard if needed. Other services stay online."}
              </p>
            </>
          ) : (
            <>
              <p>
                Open this server in the Logios Mac app and choose Settings →
                Dictation.
              </p>
              <details>
                <summary className="cursor-pointer text-t2">
                  Use the server terminal
                </summary>
                <p className="my-2 text-xs text-t2">
                  Run from the latest Logios source on the server. This
                  downloads Whisper and may restart the dashboard.
                </p>
                <Command value="python3 logios.py agent add-dictation" />
              </details>
            </>
          )}
        </>
      ) : macApp ? (
        <>
          <p className="text-t2">
            Open your server to check for Whisper or add it to your existing
            dashboard.
          </p>
          {host && validHost(host) ? (
            <Button
              className="justify-self-start"
              size="md"
              variant="solid"
              disabled={busy}
              onClick={() => void openServer()}
            >
              <Server size={15} />
              {working === "open"
                ? "Connecting…"
                : "Check dictation on " + host}
            </Button>
          ) : (
            <div>
              <Machines />
            </div>
          )}
        </>
      ) : (
        <p className="text-t2">
          Connect a speech service to dictate in Ask and on Home.
        </p>
      )}
      {!active && macSettings && (
        <div>
          <Button size="md" onClick={() => revealSettings("dictation")}>
            Mac shortcut &amp; microphone
          </Button>
        </div>
      )}
      {error && (
        <p className="text-warn" role="alert">
          {error}
        </p>
      )}
      {!busy && (
        <details
          open={(custom && !active) || (!macApp && !item.docker && !active)}
          className="group border-t border-line pt-3 min-w-0"
        >
          <summary className="flex cursor-pointer gap-1 items-center text-xs text-t2 hover:text-t1">
            <ChevronRight size={14} className="group-open:rotate-90" />
            {custom
              ? "Connection settings"
              : active
                ? "Use another speech service"
                : "Connect an existing speech service"}
          </summary>
          <div className="mt-3 grid gap-3">
            {custom && item.bundled && (
              <p className="text-t2">
                Whisper is also installed. Disconnect this service to switch
                back.
              </p>
            )}
            {children}
          </div>
        </details>
      )}
    </>
  );
}
