import { useState } from "react";
import { Check, ChevronRight, PenLine, Undo2 } from "lucide-react";
import { Button } from "@/ui";
import { json } from "@/lib/api";
import { useStore } from "@/lib/store";
import type { ChatMessage } from "@/lib/types";
import type { AI } from "@/app/Models";
import { settings, setupWithAI } from "@/lib/services";
import { retry, send } from "./send";

export function MailResult({ message }: { message: ChatMessage }) {
  const info = message.mail!;
  const [busy, setBusy] = useState(false);
  const latest = useStore((s) => s.chat.at(-1)?.id === message.id);
  const actionable = latest && !message.streaming && !message.error;
  const statusAction = info.statusAction;
  const toast = useStore((s) => s.toast);
  async function cancelReview() {
    if (!message.runId) return;
    setBusy(true);
    try {
      await json("/api/chat/runs/" + encodeURIComponent(message.runId) + "/stop", {
        method: "POST",
        body: "{}",
      });
      useStore.getState().dismissMailReview(message.id);
    } catch {
      toast("Couldn’t cancel the review. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  function open() {
    const target = info.open;
    if (target === "access")
      return window.dispatchEvent(new Event("logios:access"));
    if (target === "setup") return setupWithAI({ goal: info.goal });
    useStore.getState().setChatOpen(false);
    if (target === "home" || target === "machines" || target === "code")
      useStore.getState().go(target);
    else settings(target === "services" ? "" : target);
  }
  async function allow() {
    setBusy(true);
    try {
      const current = await json<AI>("/api/chat/models");
      const model = current.models.find((m) => m.id === info.allow);
      if (
        !model ||
        current.routes.chat !== model.id ||
        current.routes.mail !== "off"
      )
        return toast(
          "Chat settings changed. Ask again using your current model.",
        );
      const note =
        model.id.split(":")[0] === "hermes" && !current.bundledHermes
          ? " Use a trusted Hermes profile with tools disabled."
          : "";
      if (
        !confirm(
          "Allow " +
            model.label +
            " to read relevant email excerpts for chat and drafts? Automatic processing stays off." +
            note,
        )
      )
        return;
      await json("/api/models/setup", {
        method: "PUT",
        body: JSON.stringify({ id: model.id, mail: true }),
      });
      void useStore.getState().refresh();
      if (useStore.getState().chat.at(-1)?.id === message.id) retry(message.id);
    } catch {
      toast("Couldn’t update permissions. Check AI defaults.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-2 min-w-0">
      {info.coverage && (
        <span className="text-xs text-t2">{info.coverage}</span>
      )}
      {message.parts.map(
        (p, i) =>
          p.type === "text" && (
            <p
              key={i}
              className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]"
            >
              {p.text}
            </p>
          ),
      )}
      {info.confirm && !info.statusAction && actionable && (
        <div className="flex gap-2 flex-wrap">
          <Button
            variant="solid"
            onClick={() =>
              useStore.getState().sendChat("Allow once", undefined, "", true)
            }
          >
            Allow once
          </Button>
          <Button
            onClick={() => window.dispatchEvent(new Event("logios:access"))}
          >
            Chat access
          </Button>
        </div>
      )}
      {info.open && (
        <Button className="justify-self-start" onClick={open}>
          {
            {
              code: "View Code",
              access: "Chat access",
              setup: "Review setup",
              home: "Open Home",
              machines: "View machines",
              services: "Check connections",
              mail: "Connect mail",
              alerts: "Service alerts",
              schedule: "Briefing times",
            }[info.open]
          }
          <ChevronRight size={14} />
        </Button>
      )}
      {!!info.gaps?.length && (
        <details className="text-xs text-warn [overflow-wrap:anywhere]">
          <summary className="cursor-pointer">
            {info.gaps.length} unavailable
          </summary>
          {info.gaps.map((gap, i) => (
            <p key={i}>{gap}</p>
          ))}
        </details>
      )}
      {!!info.results?.length && (
        <details
          open={!!statusAction && actionable && !!info.confirm}
          className="rounded-xl border border-line bg-card text-sm overflow-hidden min-w-0"
        >
          <summary className="px-3 py-2 cursor-pointer text-t2">
            {info.results.length}{" "}
            {info.results.length === 1 ? "message" : "messages"}
            {info.statusAction ? " for review" : " on this page"}
          </summary>
          <ol className="max-h-[min(32dvh,16rem)] overflow-y-auto divide-y divide-line border-t border-line">
            {info.results.map((m, i) => (
              <li key={i} className="py-2 px-3 min-w-0">
                <p className={info.statusAction ? "break-words" : "truncate"}>
                  {i + 1}. {m.subject}
                </p>
                <p className="truncate text-xs text-t2">
                  {m.from} · {m.folder}
                </p>
                {m.mailbox && <p className="text-xs text-t2 break-all">{m.mailbox}</p>}
                {actionable && !info.statusAction && (
                  <div className="flex flex-wrap gap-x-4 gap-y-2 mt-2 text-xs">
                    <button onClick={() => send("Read message #" + (i + 1))}>
                      Read message
                    </button>
                    <button onClick={() => send("Show thread #" + (i + 1))}>
                      Read thread
                    </button>
                    {!m.sent && (
                      <button
                        onClick={() =>
                          send("Draft a reply to message #" + (i + 1))
                        }
                      >
                        Draft reply
                      </button>
                    )}
                    {m.canMarkDone && (
                      <button onClick={() => send("Mark message #" + (i + 1) + " done")}>
                        Mark done
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}
      {actionable && statusAction && info.confirm && (
        <div className="flex gap-2 flex-wrap">
          <Button
            variant="solid"
            disabled={busy}
            onClick={() =>
              useStore.getState().sendChat(statusAction, undefined, "", true)
            }
          >
            <Check size={14} /> {info.statusAction}
          </Button>
          <Button disabled={busy} onClick={() => void cancelReview()}>Cancel</Button>
        </div>
      )}
      {statusAction && info.confirm === false && (
        <p className="text-sm text-t2">Review cancelled.</p>
      )}
      {actionable && info.undoDone && (
        <Button className="justify-self-start" onClick={() => send("Undo marking done")}>
          <Undo2 size={14} /> Undo
        </Button>
      )}
      {actionable && info.canMarkDone && (
        <Button className="justify-self-start" onClick={() => send("Mark these done")}>
          <Check size={14} /> Mark this page done
        </Button>
      )}
      {actionable && info.readMore && (
        <Button
          className="justify-self-start"
          onClick={() => send("Continue reading message #1")}
        >
          Read next section
        </Button>
      )}
      {actionable && info.more && !info.confirm && (
        <Button
          className="justify-self-start"
          onClick={() => send("Continue search for older results")}
        >
          Continue search
        </Button>
      )}
      {info.allow && latest && (
        <Button
          className="justify-self-start"
          variant="solid"
          disabled={busy}
          onClick={() => void allow()}
        >
          Allow and ask again
        </Button>
      )}
      {info.drafts?.map((d) => (
        <button
          key={d.id}
          type="button"
          className="rounded-xl bg-card hover:bg-card-hover border border-line flex items-center gap-3 p-3 text-left min-w-0"
          onClick={() => {
            useStore.setState({ reviewDraftId: d.id, chatOpen: false });
            useStore.getState().go("mail");
          }}
        >
          <PenLine size={16} className="shrink-0 text-t2" />
          <span className="flex-1 min-w-0">
            <span className="block truncate text-xs text-t2">
              Review draft · {d.to}
            </span>
            <span className="block truncate text-sm font-medium">
              {d.subject}
            </span>
            {d.preview && (
              <span className="mt-1 line-clamp-2 text-sm text-t2 [overflow-wrap:anywhere]">
                {d.preview}
              </span>
            )}
          </span>
          <ChevronRight className="text-t2 shrink-0" size={16} />
        </button>
      ))}
    </div>
  );
}
