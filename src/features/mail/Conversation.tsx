import { AnimatePresence, motion } from "motion/react";
import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { easeOut, spring } from "@/lib/motion";
import type { Mail, MailMessage } from "@/lib/types";
import { Avatar, Card } from "@/ui";
import { preview, readerTime, splitQuoted } from "./mailUi";

/** Earlier messages hide behind one row once there are this many. */
const FOLD_AT = 3;

const reveal = {
  initial: { height: 0, opacity: 0 },
  animate: { height: "auto", opacity: 1, transition: spring.smooth },
  exit: { height: 0, opacity: 0, transition: { duration: 0.16, ease: easeOut } },
};

/**
 * The Logios conversation, oldest first, in one card. The latest incoming
 * message (and anything after it) is open; older ones are one-line headers,
 * folded behind "Show n earlier messages" when there are several.
 *
 * Message text comes from strangers: it is only ever rendered as text, and
 * links in it stay plain text.
 */
export function Conversation({ mail, messages }: { mail: Mail; messages: MailMessage[] }) {
  const key = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].kind === "incoming") return i;
    return messages.length - 1;
  }, [messages]);
  const earlier = key;
  const [unfolded, setUnfolded] = useState(earlier < FOLD_AT);
  const [open, setOpen] = useState<Set<string>>(() => new Set(messages.slice(key).map((m) => m.id)));
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <Card flush className="overflow-hidden" data-conversation>
      <AnimatePresence initial={false}>
        {!unfolded && (
          <motion.div key="fold" {...reveal} exit={{ height: 0, opacity: 0, transition: { duration: 0.12 } }}>
            <button
              type="button"
              data-action="earlier"
              onClick={() => setUnfolded(true)}
              className="flex h-11 w-full items-center gap-2 border-b border-line px-5 text-left text-sm text-t2 outline-offset-[-2px] transition-colors duration-150 hover:bg-card-hover hover:text-t1 max-sm:px-4"
            >
              <span className="flex -space-x-1.5" aria-hidden>
                {[...new Set(messages.slice(0, earlier).map((m) => m.sender))].slice(0, 3).map((s) => (
                  <Avatar key={s} name={s} size={18} className="ring-2 ring-card" />
                ))}
              </span>
              Show {earlier} earlier messages
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {messages.map((m, i) => {
        if (i < earlier && !unfolded) return null;
        return (
          <motion.div
            key={m.id}
            initial={i < earlier ? reveal.initial : false}
            animate={reveal.animate}
            className={cn("overflow-hidden", i > 0 && "border-t border-line")}
          >
            <Message
              message={m}
              mail={mail}
              open={open.has(m.id)}
              onToggle={() => toggle(m.id)}
              last={i === messages.length - 1}
            />
          </motion.div>
        );
      })}
    </Card>
  );
}

function Message({
  message: m,
  mail,
  open,
  onToggle,
  last,
}: {
  message: MailMessage;
  mail: Mail;
  open: boolean;
  onToggle: () => void;
  last: boolean;
}) {
  const mine = m.kind === "outgoing";
  const note = m.kind === "note";
  const name = mine ? "You" : m.sender || mail.from;

  return (
    <div data-message={m.id} data-kind={m.kind} className={cn(mine && "bg-white/[0.025]")}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className={cn(
          "flex w-full items-center gap-3 px-5 text-left outline-offset-[-2px] transition-colors duration-150 max-sm:px-4",
          open ? "pt-4 pb-1" : "h-12 hover:bg-card-hover",
        )}
      >
        <MessageAvatar kind={m.kind} name={name} service={!mine && !note && mail.service && m.sender === mail.from} />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className={cn("shrink-0 text-sm font-medium", note ? "text-t3" : "text-t1")}>
            {name}
            {note && <span className="font-normal text-t3"> · Note</span>}
          </span>
          {!open && <span className="min-w-0 truncate text-sm text-t3">{preview(m.text)}</span>}
        </span>
        <span className="shrink-0 text-xs tabular-nums text-t3">{readerTime(m.at)}</span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div {...reveal} className="overflow-hidden">
            <MessageText
              text={m.text}
              muted={note}
              className={cn("pl-14 pr-5 max-sm:pl-4 max-sm:pr-4", last ? "pb-5" : "pb-4")}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function MessageAvatar({ kind, name, service }: { kind: MailMessage["kind"]; name: string; service?: boolean }) {
  if (kind === "note") {
    return (
      <span
        className="grid size-6 shrink-0 place-items-center rounded-full border border-dashed border-line-2"
        aria-hidden
      />
    );
  }
  if (kind === "outgoing") {
    return (
      <span
        aria-hidden
        className="grid size-6 shrink-0 place-items-center rounded-full bg-white text-[9px] font-semibold text-black"
      >
        You
      </span>
    );
  }
  return <Avatar name={name} square={service} size={24} />;
}

function MessageText({ text, muted, className }: { text: string; muted?: boolean; className?: string }) {
  const { main, quoted } = useMemo(() => splitQuoted(text), [text]);
  const [showQuoted, setShowQuoted] = useState(false);
  return (
    <div className={className}>
      <p
        className={cn(
          "whitespace-pre-wrap break-words text-base leading-[1.65] [overflow-wrap:anywhere]",
          muted ? "text-t3" : "text-t2",
        )}
      >
        {main || " "}
      </p>
      {quoted && (
        <>
          <button
            type="button"
            data-action="quoted"
            aria-expanded={showQuoted}
            onClick={() => setShowQuoted((v) => !v)}
            className="-ml-1.5 mt-2 flex h-6 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-t3 transition-colors duration-150 hover:bg-fill hover:text-t1"
          >
            {showQuoted ? "Hide quoted text" : "Show quoted text"}
            <motion.span animate={{ rotate: showQuoted ? 180 : 0 }} transition={spring.snappy} className="flex">
              <ChevronDown size={14} strokeWidth={1.5} />
            </motion.span>
          </button>
          <AnimatePresence initial={false}>
            {showQuoted && (
              <motion.div {...reveal} className="overflow-hidden">
                <p className="mt-2 whitespace-pre-wrap border-l border-line pl-4 text-sm leading-relaxed text-t3 [overflow-wrap:anywhere]">
                  {quoted}
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

/** Calm placeholder while Logios sends the conversation. */
export function ConversationSkeleton() {
  return (
    <Card data-conversation-loading aria-busy="true" aria-label="Loading the conversation" className="max-sm:p-4">
      <motion.div
        animate={{ opacity: [0.55, 1, 0.55] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
      >
        <div className="flex items-center gap-3">
          <span className="size-6 rounded-full bg-fill" />
          <span className="h-2.5 w-28 rounded-full bg-fill" />
          <span className="ml-auto h-2.5 w-10 rounded-full bg-fill" />
        </div>
        <div className="mt-4 flex flex-col gap-3 pl-9 max-sm:pl-0">
          {[92, 100, 84, 58].map((w, i) => (
            <span key={i} className="h-2.5 rounded-full bg-fill" style={{ width: `${w}%` }} />
          ))}
        </div>
      </motion.div>
    </Card>
  );
}
