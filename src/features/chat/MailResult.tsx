import { useState } from "react";
import { ChevronRight, PenLine } from "lucide-react";
import { Button } from "@/ui";
import { json } from "@/lib/api";
import { useStore } from "@/lib/store";
import type { ChatMessage } from "@/lib/types";
import type { AI } from "@/app/Models";
import { retry } from "./send";

export function MailResult({ message }: { message: ChatMessage }) {
  const info = message.mail!;
  const [busy, setBusy] = useState(false);
  const latest = useStore((s) => s.chat.at(-1)?.id === message.id);
  const toast = useStore((s) => s.toast);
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
