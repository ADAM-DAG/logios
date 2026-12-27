import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, FileKey2, Mail } from "lucide-react";
import { Button, Card } from "@/ui";
import { json, post } from "@/lib/api";
import type { Mailbox } from "./MailboxSettings";

type Status = {
  available: boolean;
  configured: boolean;
  status: string;
  error: string;
};
type Client = { client_id: string; client_secret: string };
const endpoint = "/api/mail/google/";
const link = "underline underline-offset-4";

export function GoogleMail({
  editing,
  initialUser,
  replies,
  done,
  cancel,
  password,
}: {
  editing?: Mailbox;
  initialUser?: string;
  replies: boolean;
  done: () => Promise<void>;
  cancel: () => void;
  password: () => void;
}) {
  const [status, setStatus] = useState<Status>();
  const [url, setURL] = useState("");
  const [error, warn] = useState("");
  const [write, setWrite] = useState(editing?.sending ?? replies);
  const [ai, setAI] = useState(!!editing?.gmail && !!editing.aiAllowed);
  const [label, setLabel] = useState(editing?.label ?? "");
  const [busy, wait] = useState(false);
  const [replace, setReplace] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const client = useRef<Client | undefined>(undefined);
  const finish = useRef(done);
  finish.current = done;
  useEffect(() => {
    let active = true;
    let timer = 0;
    async function check() {
      try {
        const value = await json<Status>(endpoint + "status");
        if (!active) return;
        setStatus(value);
        if (!url) return;
        if (value.status === "waiting") {
          timer = window.setTimeout(check, 1200);
          return;
        }
        setURL("");
        if (value.status === "connected") {
          await finish.current();
          return;
        }
        warn(value.error || "Sign-in ended. Try again.");
      } catch {
        if (active) {
          warn("Check the dashboard connection and try again.");
          setURL("");
        }
      }
    }
    void check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [url]);
  useEffect(() => {
    if (!url) return;
    return () => {
      // Only cancel our outstanding login when leaving this form.
      void cancelLogin(url).catch(() => {});
    };
  }, [url]);
  function cancelLogin(href: string) {
    return post(endpoint + "cancel", {
      state: new URL(href).searchParams.get("state"),
    });
  }
  async function load(f?: File) {
    if (!f) return;
    warn("");
    setLoaded(false);
    client.current = undefined;
    try {
      if (f.size > 16384) throw Error();
      const c = JSON.parse(await f.text()).installed;
      if (
        !c?.client_id?.endsWith(".apps.googleusercontent.com") ||
        !c.client_secret
      )
        throw Error();
      client.current = {
        client_id: c.client_id,
        client_secret: c.client_secret,
      };
      setLoaded(true);
    } catch {
      warn("Choose the Desktop app JSON downloaded from Google Cloud.");
    }
  }
  async function start() {
    wait(true);
    warn("");
    try {
      const data = await post<{ url: string }>(endpoint + "start", {
        installed: client.current,
        updateId: editing?.id,
        user: editing?.user ?? initialUser,
        label,
        write,
        ai,
      });
      const u = new URL(data.url);
      if (
        u.origin !== "https://accounts.google.com" ||
        u.pathname !== "/o/oauth2/v2/auth"
      )
        throw Error("Invalid sign-in link.");
      setURL(u.href);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function stop() {
    if (url) {
      try {
        await cancelLogin(url);
      } catch {
        warn("Couldn’t cancel. Check the connection.");
        return;
      }
      setURL("");
      return;
    }
    cancel();
  }
  const needsFile = !status?.configured || replace;
  return (
    <div className="grid gap-3 min-w-0">
      <Card className="grid gap-3">
        <div className="flex items-center gap-2 font-medium">
          <Mail size={17} />
          {editing?.user || initialUser || "Gmail"}
        </div>
        {url ? (
          <>
            <p className="text-sm text-t2">
              Finish in your browser. Keep Logios and your server connection
              open.
            </p>
            <a
              className="bg-white text-black py-2.5 rounded-lg text-center font-medium"
              target="_blank"
              rel="noreferrer"
              href={url}
            >
              Sign in with Google ↗
            </a>
          </>
        ) : status?.available === false ? (
          <p className="text-warn">
            Open this dashboard through Logios for Mac to sign in.
          </p>
        ) : (
          <>
            {needsFile && status && (
              <div className="text-sm text-t2 grid gap-2">
                <p className="text-t1 font-medium">One-time Google setup</p>
                <p>
                  1.{" "}
                  <a
                    className={link}
                    target="_blank"
                    rel="noreferrer"
                    href="https://console.cloud.google.com/auth/overview/personal"
                  >
                    Open Google Cloud ↗
                  </a>{" "}
                  with your Gmail account. Choose Desktop app and download the
                  JSON.
                </p>
                <p>
                  2.{" "}
                  <a
                    className={link}
                    target="_blank"
                    rel="noreferrer"
                    href="https://console.cloud.google.com/apis/library/gmail.googleapis.com"
                  >
                    Enable Gmail API ↗
                  </a>{" "}
                  in that project.
                </p>
                <input
                  type="file"
                  ref={file}
                  className="hidden"
                  aria-label="Google Desktop client JSON"
                  accept=".json,application/json"
                  onChange={(e) => {
                    void load(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <Button
                  size="md"
                  disabled={busy}
                  onClick={() => file.current?.click()}
                >
                  <FileKey2 size={15} />
                  {loaded
                    ? "Desktop client selected · Change"
                    : "Choose Google JSON"}
                </Button>
                <p>
                  Personal mode works only for the Google account that created
                  the client. Never paste the file into chat.
                </p>
              </div>
            )}
            {status?.configured && !replace && (
              <button
                type="button"
                className="text-left text-sm text-t2"
                onClick={() => setReplace(true)}
              >
                Use a different Google client…
              </button>
            )}
            <input
              aria-label="Gmail label"
              className="text-base border border-line rounded-lg bg-bg px-3 py-2 min-w-0"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Label (optional)"
              maxLength={100}
            />
            <label className="flex gap-2 items-start text-sm">
              <input
                type="checkbox"
                className="mt-0.5 accent-white"
                checked={write}
                onChange={(e) => setWrite(e.target.checked)}
              />
              Allow sending and moving mail to Trash with my approval
            </label>
            <label className="flex gap-2 items-start text-sm">
              <input
                type="checkbox"
                className="mt-0.5 accent-white"
                checked={ai}
                onChange={(e) => setAI(e.target.checked)}
              />
              Allow Mail AI to share message text with my selected model for
              summaries, sorting and drafts
            </label>
            {ai && (
              <p className="text-sm text-warn">
                Use a provider that won’t train on your mail. Automation stays
                off until you enable it in Mail AI.
              </p>
            )}
            <p className="text-sm text-t2">
              Logios reads Gmail on this dashboard and stores an encrypted
              Google grant here for background access. Disconnect to revoke
              access.{" "}
              <a
                className={link}
                href="https://developers.google.com/workspace/workspace-api-user-data-developer-policy"
                target="_blank"
                rel="noreferrer"
              >
                Google’s Limited Use rules ↗
              </a>
            </p>
            <Button
              size="md"
              className="h-10"
              variant="solid"
              disabled={busy || !status?.available || (needsFile && !loaded)}
              onClick={() => void start()}
            >
              Continue to Google <ArrowUpRight size={15} />
            </Button>
          </>
        )}
        {error && (
          <p role="alert" className="text-warn text-sm">
            {error}
          </p>
        )}
      </Card>
      <div className="flex items-center gap-2">
        <Button disabled={busy} onClick={() => void stop()}>
          {url ? "Cancel sign-in" : "Cancel"}
        </Button>
        {!url && !editing?.gmail && (
          <Button variant="ghost" onClick={password}>
            Use an app password instead
          </Button>
        )}
      </div>
    </div>
  );
}
