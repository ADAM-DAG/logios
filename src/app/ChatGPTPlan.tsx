import { useEffect, useState } from "react";
import { ProviderIcon } from "@/ui/ProviderIcon";
import { ChatGPTMachine } from "./Machines";
import { Button } from "@/ui";

export type PlanAccount = {
  connected: boolean;
  sessionOnly?: boolean;
  returning: boolean;
  email?: string;
};

export function PlanUsage() {
  return (
    <span className="text-xs text-t2">
      Using ChatGPT plan ·{" "}
      <a
        className="underline"
        target="_blank"
        rel="noreferrer"
        href="https://chatgpt.com/settings/usage"
      >
        Manage usage
      </a>
    </span>
  );
}

export function ChatGPTPlan({
  account,
  refresh,
  setup = false,
}: {
  setup?: boolean;
  account: PlanAccount;
  refresh: () => void;
}) {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [welcome, setWelcome] = useState(false);
  useEffect(() => {
    if (!link) return;
    const controller = new AbortController();
    let timer: number;
    async function check() {
      try {
        const res = await fetch("/api/chatgpt/status", {
          signal: controller.signal,
        });
        if (!res.ok) throw Error();
        const { status } = await res.json();
        if (controller.signal.aborted) return;
        if (status === "waiting") {
          timer = window.setTimeout(check, 1200);
          return;
        }
        setLink("");
        if (status === "connected") {
          setWelcome(!account.returning);
          refresh();
        } else
          setMessage(
            "Sign-in ended. Try again and allow plan usage, or choose another provider.",
          );
      } catch {
        if (!controller.signal.aborted) {
          setLink("");
          setMessage("Check the connection and reopen AI defaults.");
        }
      }
    }
    timer = window.setTimeout(check, 1000);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [link, account.returning, refresh]);
  async function act(
    action: "start" | "disconnect" | "cancel",
    newAccount = false,
  ) {
    if (
      action === "disconnect" &&
      !confirm("Disconnect ChatGPT and turn off only the tasks using it?")
    )
      return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/chatgpt/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ new: newAccount }),
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (action === "start") {
        const url = new URL(data.url);
        if (
          url.origin !== "https://auth.openai.com" ||
          url.pathname !== "/api/accounts/authorize"
        )
          throw Error();
        setLink(url.href);
      } else {
        setLink("");
        setWelcome(false);
        if (action === "disconnect") {
          if (!data.revoked)
            setMessage(
              "Signed out locally. Disconnect Logios in ChatGPT settings to finish.",
            );
          refresh();
        }
      }
    } catch {
      setMessage("Couldn’t update ChatGPT. Reopen AI defaults and try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-2 min-w-0">
      {account.sessionOnly && (
        <p className="text-sm text-t2">
          {account.connected
            ? "Connected until you disconnect ChatGPT or restart this dashboard. Closing the Mac app leaves this session running."
            : "Only connect on a private server you control. Logios keeps sign-in tokens in memory until the dashboard restarts. Requests for the tasks you enable go to OpenAI and count toward your plan."}
        </p>
      )}
      {account.connected ? (
        <>
          <div className="flex items-center flex-wrap gap-2">
            <ProviderIcon
              provider="chatgpt"
              color="currentColor"
              className="size-4"
            />
            <span className="flex-1 break-all">
              ChatGPT · {account.email || "Connected"}
            </span>
            <Button disabled={busy} onClick={() => void act("disconnect")}>
              Disconnect
            </Button>
          </div>
          {welcome && (
            <div role="status" className="rounded-lg bg-bg p-3 grid gap-2">
              <p>
                Choose which tasks use your ChatGPT allowance. Manage usage in
                ChatGPT settings.
              </p>
              <Button
                className="justify-self-start"
                onClick={() => setWelcome(false)}
              >
                Got it
              </Button>
            </div>
          )}
        </>
      ) : link ? (
        <div className={setup ? "grid gap-3 p-4" : "grid gap-2"}>
          <p className="text-t2">
            Approve access to your plan in your browser, then return to Logios.
            Your models stay the same until you save.
          </p>
          <div className="flex flex-wrap gap-3 items-center">
            <a
              data-oai-siwc-button=""
              className="inline-flex items-center gap-2 bg-white text-black py-2 px-4 font-medium rounded-lg"
              href={link}
              target="_blank"
              rel="noreferrer"
            >
              <ProviderIcon
                provider="chatgpt"
                color="currentColor"
                className="size-5"
              />
              Continue with ChatGPT
            </a>
            {account.returning && (
              <Button disabled={busy} onClick={() => void act("start", true)}>
                Different account
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => void act("cancel")}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : setup ? (
        <ChatGPTMachine disabled={busy} open={() => void act("start")} />
      ) : (
        <Button
          className="justify-self-start"
          disabled={busy}
          onClick={() => void act("start")}
        >
          Connect ChatGPT plan
        </Button>
      )}
      {message && (
        <p role="status" className="text-t2">
          {message}
        </p>
      )}
    </div>
  );
}
