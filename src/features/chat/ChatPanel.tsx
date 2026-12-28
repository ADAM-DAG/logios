import { MailResult } from "./MailResult";
import { PlanUsage } from "@/app/ChatGPTPlan";
import { settings } from "@/lib/services";
import { ChevronDown, Square, ShieldCheck, Activity as Pulse, ListTodo, Plug } from "lucide-react";
import { AlertCircle, ArrowDown, Inbox, Mail, PenLine, RotateCw, SquarePen, Terminal, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { retryPlan } from "@/lib/chatRetry";
import { clock } from "@/lib/format";
import { useHotkeys } from "@/lib/hotkeys";
import { usePhone, useWide } from "@/lib/media";
import { easeOut, spring } from "@/lib/motion";
import { useStore } from "@/lib/store";
import type { ChatMessage, ChatPart } from "@/lib/types";
import { IconButton, Mark, Spinner } from "@/ui";
import { inboxPrompts, livePrompts, onComposerRequest, prompts } from "./bus";
import { LimitCard, MailsCard, ThreadsCard } from "./cards";
import { Composer, type ComposerHandle } from "./Composer";
import { Markdown } from "./markdown";
import { newConversation, retry, send, unqueue, useQueue, type Queued } from "./send";
import { separatorLabel } from "./time";

const HOUR = 3600e3;

/* ---------------- Streaming text ---------------- */

/**
 * Text arrives in bursts. Reveal it at a steady pace that catches up with
 * the backlog, so the message grows smoothly instead of in jumps.
 */
function useSmoothText(text: string, streaming: boolean) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(text.length);
  const target = useRef(text.length);
  target.current = text.length;
  const behind = shown < text.length;

  useEffect(() => {
    if (shown > text.length || reduced) setShown(text.length);
  }, [text.length, shown, reduced]);

  useEffect(() => {
    if (!behind || reduced) return;
    const raf = requestAnimationFrame(() =>
      setShown((n) => {
        const t = target.current;
        if (n >= t) return n;
        // Catch up in about 8 frames while streaming, faster once it is done.
        return Math.min(t, n + Math.max(2, Math.ceil((t - n) / (streaming ? 8 : 3))));
      }),
    );
    return () => cancelAnimationFrame(raf);
  }, [behind, shown, streaming, reduced]);

  let cut = Math.min(shown, text.length);
  // Don't split a surrogate pair (emoji) in half.
  if (cut > 0 && cut < text.length && /[\uD800-\uDBFF]/.test(text[cut - 1])) cut++;
  const flowing = streaming || cut < text.length;
  // Keep the caret against the last word, not after a trailing space.
  return { text: flowing ? text.slice(0, cut).replace(/[ \t]+$/, "") : text, flowing };
}

/** Zero-width caret, so the line never reflows when it appears or goes away. */
function Caret() {
  return (
    <span aria-hidden className="relative inline-block h-[1em] w-0 align-[-0.14em]">
      <motion.span
        className="absolute left-[2px] top-0 h-full w-[2px] rounded-full bg-t1"
        initial={{ opacity: 0 }}
        animate={{ opacity: [1, 1, 0.25, 1] }}
        transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut", times: [0, 0.4, 0.7, 1] }}
      />
    </span>
  );
}

function useElapsed(since: number, active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [active]);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  if (s < 4) return null;
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

function Activity({ label, hasText }: { label?: string; hasText: boolean }) {
  // Time on the current step, so a long tool run reads as progress, not a hang.
  const since = useRef(Date.now());
  const last = useRef(label);
  if (label && label !== last.current) {
    last.current = label;
    since.current = Date.now();
  }
  const elapsed = useElapsed(since.current, !!label);
  return (
    <AnimatePresence initial={false}>
      {label && (
        <motion.div
          key="activity"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto", transition: { duration: 0.22, ease: easeOut } }}
          exit={{ opacity: 0, height: 0, transition: { duration: 0.18, ease: easeOut } }}
          className="overflow-hidden"
          data-activity
        >
          <div className={cn("flex h-5 items-center gap-2 text-xs text-t3", hasText && "mt-2")} role="status">
            <Spinner size={11} />
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={label}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.14, ease: easeOut }}
                className="truncate"
              >
                {label}
              </motion.span>
            </AnimatePresence>
            {elapsed && <span className="shrink-0 tabular-nums text-t4">{elapsed}</span>}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function StreamingText({ text, streaming, activity }: { text: string; streaming: boolean; activity?: string }) {
  const smooth = useSmoothText(text, streaming);
  const empty = !smooth.text.trim();
  return (
    <>
      {empty && streaming && !activity ? (
        <Dots />
      ) : (
        !empty && (
          <Markdown
            text={smooth.text}
            open={smooth.flowing}
            tail={smooth.flowing && !activity ? <Caret /> : undefined}
          />
        )
      )}
      <Activity label={streaming ? activity : undefined} hasText={!empty} />
    </>
  );
}

/* ---------------- Messages ---------------- */

const mine: Variants = {
  hidden: { opacity: 0, y: 18, scale: 0.97 },
  show: { opacity: 1, y: 0, scale: 1, transition: { ...spring.smooth, opacity: { duration: 0.14 } } },
};
const theirs: Variants = {
  hidden: { opacity: 0, y: 6 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.26, ease: easeOut, when: "beforeChildren", staggerChildren: 0.06 },
  },
};
const line: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.2 } },
};

function Part({ part, message, last }: { part: ChatPart; message: ChatMessage; last: boolean }) {
  switch (part.type) {
    case "text":
      return (
        <motion.div variants={line} className="[&+&]:mt-3">
          {message.streaming || (last && message.role === "hermes") ? (
            <StreamingText text={part.text} streaming={!!message.streaming} activity={message.activity} />
          ) : (
            <Markdown text={part.text} />
          )}
        </motion.div>
      );
    case "mails":
      return <MailsCard mailIds={part.mailIds} more={part.more} />;
    case "threads":
      return <ThreadsCard threadIds={part.threadIds} more={part.more} />;
    case "limit":
      return <LimitCard subscriptionId={part.subscriptionId} windowId={part.windowId} />;
  }
}

function Time({ at, className }: { at: number; className?: string }) {
  return (
    <time
      dateTime={new Date(at).toISOString()}
      className={cn(
        "pointer-events-none select-none text-2xs tabular-nums text-t4 opacity-0 transition-opacity duration-150 group-hover/msg:opacity-100",
        className,
      )}
    >
      {clock(at)}
    </time>
  );
}

function Failed({ message }: { message: ChatMessage }) {
  const kind = useStore((s) => retryPlan(s.chat, message.id, s.model)?.kind);
  const hint = kind === "photo" ? "Attach the photo again to resend this message."
    : kind === "approval" ? "Ask for a new review before approving again."
    : kind === "changed" ? "The model changed. Send a new message to use it."
    : undefined;
  const raw = message.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join(" ")
    .trim();
  const reason = !raw || /failed to fetch|networkerror|load failed/i.test(raw) ? "Couldn't reach the assistant" : raw;
  return (
    <div className="flex min-h-6 items-center gap-2 text-sm" data-error>
      <AlertCircle size={14} strokeWidth={1.75} className="shrink-0 text-bad" aria-hidden />
      <div className="min-w-0 flex-1 text-t2">
        <p className="truncate" title={reason}>{reason}</p>
        {hint && <p className="text-xs">{hint}</p>}
      </div>
      {kind === "text" && <button
        type="button"
        onClick={() => retry(message.id)}
        data-retry
        className="flex h-6 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-t1 transition-colors duration-150 hover:bg-fill"
      >
        <RotateCw size={12} strokeWidth={1.75} aria-hidden />
        Retry
      </button>}
    </div>
  );
}

const Message = memo(function Message({ message, fresh }: { message: ChatMessage; fresh: boolean }) {
  const me = message.role === "me";
  if (me) {
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ");
    return (
      <div className="group/msg flex items-end justify-end gap-2.5">
        <Time at={message.at} className="pb-1.5" />
        <motion.div
          variants={mine}
          initial={fresh ? "hidden" : false}
          animate="show"
          data-message={message.id}
          data-role="me"
          className="w-fit min-w-0 max-w-[85%] origin-bottom-right whitespace-pre-wrap rounded-[16px] rounded-br-[5px] bg-raise-3 px-3.5 py-2 text-sm leading-relaxed text-t1 [overflow-wrap:anywhere]"
        >
          {text}
        </motion.div>
      </div>
    );
  }
  const lastText = message.parts.reduce((n, p, i) => (p.type === "text" ? i : n), -1);
  return (
    <motion.div
      variants={theirs}
      initial={fresh ? "hidden" : false}
      animate="show"
      data-message={message.id}
      data-role="hermes"
      data-streaming={message.streaming || undefined}
      className="group/msg relative min-w-0 text-t1"
    >
      {message.title ? (
        <div className="mb-1.5 flex h-5 items-center gap-2 text-xs" data-scheduled>
          <span className="truncate font-medium text-t2">{message.title}</span>
          <time dateTime={new Date(message.at).toISOString()} className="shrink-0 tabular-nums text-t4">
            {clock(message.at)}
          </time>
        </div>
      ) : (
        !message.streaming && <Time at={message.at} className="absolute -top-5 left-0" />
      )}
      {message.mail && !message.error ? (
        <MailResult message={message} />
      ) : message.error ? (
        <Failed message={message} />
      ) : (
        message.parts.map((part, i) => <Part key={i} part={part} message={message} last={i === lastText} />)
      )}
    </motion.div>
  );
});

function QueuedMessage({ item }: { item: Queued }) {
  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { ...spring.smooth, opacity: { duration: 0.14 } } }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12 } }}
      className="mt-2 flex flex-col items-end gap-1"
      data-queued={item.id}
    >
      <div className="w-fit min-w-0 max-w-[85%] whitespace-pre-wrap rounded-[16px] rounded-br-[5px] border border-dashed border-line-2 px-3.5 py-2 text-sm leading-relaxed text-t2 [overflow-wrap:anywhere]">
        {item.text}
      </div>
      <div className="flex items-center gap-2 text-2xs text-t4">
        Sends after this reply
        <button
          type="button"
          onClick={() => unqueue(item.id)}
          className="rounded px-1 text-t3 transition-colors duration-150 hover:text-t1"
        >
          Cancel
        </button>
      </div>
    </motion.div>
  );
}

function Dots() {
  return (
    <div role="status" aria-label="Assistant is typing" data-typing className="flex h-[22px] items-center gap-[5px]">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="size-[6px] rounded-full bg-t2"
          animate={{ opacity: [0.25, 1, 0.25], y: [0, -2, 0] }}
          transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut", delay: i * 0.16 }}
        />
      ))}
    </div>
  );
}

/** Dots before anything arrives; a quiet timer once it is taking a while. */
function Typing({ since }: { since: number }) {
  const elapsed = useElapsed(since, true);
  return (
    <motion.div
      key="typing"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0, transition: { duration: 0.2, ease: easeOut, delay: 0.12 } }}
      exit={{ opacity: 0, transition: { duration: 0.1 } }}
      className="flex items-center gap-3"
    >
      <Dots />
      {elapsed && <span className="text-xs tabular-nums text-t4">{elapsed}</span>}
    </motion.div>
  );
}

function Separator({ at }: { at: number }) {
  return (
    <div className="flex justify-center pb-1 pt-3 first:pt-0">
      <time dateTime={new Date(at).toISOString()} className="text-2xs tabular-nums text-t4">
        {separatorLabel(at)}
      </time>
    </div>
  );
}

/* ---------------- Suggestions ---------------- */

interface Suggestion {
  label: string;
  text: string;
  icon: typeof Inbox;
  fill?: boolean;
}

const SAMPLE: Suggestion[] = [
  { label: "Triage inbox", text: prompts.triage, icon: Inbox },
  { label: "What's running?", text: prompts.running, icon: Terminal },
  { label: "Settle finished", text: prompts.settle, icon: RotateCw },
  { label: "How much is left?", text: prompts.limits, icon: Mail },
  { label: "New thread", text: prompts.thread, icon: PenLine, fill: true },
];
const LIVE_ICONS = [Pulse, ListTodo, Plug, PenLine, Mail, Terminal, PenLine];
const LIVE: Suggestion[] = livePrompts.map((p, i) => ({ label: p.label, text: p.text, icon: LIVE_ICONS[i] }));

const WITH_MAIL: Suggestion[] = [
  ...inboxPrompts.map((p, i) => ({...p, icon:[Inbox,Mail,PenLine][i]})),
  ...LIVE.slice(0,3),
];

function useSuggestions() {
  const live = useStore((s) => s.live);
  const connected = useStore((s) => !!s.overview?.inboxCount);
  return live ? connected ? WITH_MAIL : LIVE : SAMPLE;
}

function Chips({ onFill }: { onFill: (text: string) => void }) {
  const chips = useSuggestions();
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  const measure = () => {
    const el = ref.current;
    if (!el) return;
    setEdges({ start: el.scrollLeft > 2, end: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  };
  useLayoutEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, [chips]);
  const mask = `linear-gradient(to right, ${edges.start ? "transparent" : "#000"} 0, #000 ${edges.start ? 40 : 0}px, #000 calc(100% - ${edges.end ? 56 : 0}px), ${edges.end ? "transparent" : "#000"} 100%)`;
  return (
    <div
      ref={ref}
      onScroll={measure}
      role="toolbar"
      aria-label="Suggestions"
      style={{ maskImage: mask, WebkitMaskImage: mask }}
      className="no-scrollbar flex shrink-0 gap-1.5 overflow-x-auto px-3 pt-1"
    >
      {chips.map((c) => (
        <motion.button
          key={c.label}
          type="button"
          title={c.fill ? undefined : c.text}
          whileTap={{ scale: 0.95 }}
          transition={spring.snappy}
          onClick={() => (c.fill ? onFill(c.text) : send(c.text))}
          data-chip={c.label}
          className="h-7 shrink-0 whitespace-nowrap rounded-full border border-line-2 px-3 text-xs text-t2 transition-colors duration-150 hover:border-white/25 hover:bg-hover hover:text-t1 max-sm:h-9 max-sm:px-3.5 max-sm:text-sm"
        >
          {c.label}
        </motion.button>
      ))}
    </div>
  );
}

function Empty({ onFill, offline }: { onFill: (text: string) => void; offline: boolean }) {
  const items = useSuggestions();
  const live = useStore((s) => s.live);
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: easeOut }}
      className="pb-1"
      data-chat-empty
    >
      <Mark size={28} />
      <p className="mt-4 text-base text-t1">
        {offline
          ? "The assistant is offline."
          : live
            ? "What can I help with?"
            : "Ask about mail, threads or limits."}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2" role="list" aria-label="Start with">
        {items.map((c) => {
          const I = c.icon;
          return (
            <motion.button
              key={c.label}
              type="button"
              role="listitem"
              whileTap={{ scale: 0.98 }}
              transition={spring.snappy}
              onClick={() => (c.fill ? onFill(c.text) : send(c.text))}
              data-starter={c.label}
              className="group/s flex h-12 items-center gap-2 border border-line bg-card rounded-xl px-3 text-left text-sm text-t1 transition-colors duration-150 hover:bg-card-hover max-sm:h-11"
            >
              <I
                size={16}
                strokeWidth={1.5}
                className="shrink-0 text-t3 transition-colors duration-150 group-hover/s:text-t2"
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate">{c.label}</span>
            </motion.button>
          );
        })}
      </div>
    </motion.div>
  );
}

/* ---------------- Panel ---------------- */

const aiServices = ["hermes", "ollama", "compatible", "chatgpt"];

export default function ChatPanel() {
  const chat = useStore((s) => s.chat);
  const typing = useStore((s) => s.hermesTyping);
  const open = useStore((s) => s.chatOpen);
  const live = useStore((s) => s.live);
  const model = useStore((s) => s.model);
  const chatStatus = useStore((s) => s.overview?.chatStatus);
  const [photoModel, setPhotoModel] = useState<{id: string; label: string}>();
  const [needsStarter, setNeedsStarter] = useState(false);
  const [planChat,setPlanChat]=useState(false);
  const [defaultId, setDefaultId] = useState("");
  const [catalog, setCatalog] = useState<"loading" | "ready" | "failed">("loading");
  const [refresh, reload] = useState(0);
  const [models, setModels] = useState<{ id: string; label: string }[]>([]);
  const connected = useStore((s) => s.overview?.services.some((x) => aiServices.includes(x.id)));
  const activeModel = needsStarter && model === "hermes" ? "" : model;
  const missing = !!activeModel && catalog === "ready" && !models.some((m) => m.id === activeModel);
  const needsModel = live && (missing || (!activeModel && (chatStatus === "unselected" || chatStatus === "off" || chatStatus === "unavailable")));
  const offline = useStore(
    (s) =>
      s.syncError || !s.overview?.services.some((x) => aiServices.includes(x.id) && x.status === "up"),
  );
  useEffect(() => {
    if (!open || !connected) return;
    const controller = new AbortController();
    setCatalog("loading");
    fetch("/api/chat/models", { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        if (!Array.isArray(data.models) || !data.routes) throw Error();
        setCatalog("ready");
        setDefaultId(data.routes.chat);
        setModels(data.models);
        setPlanChat(data.routes.chat.startsWith("chatgpt:"));
        setNeedsStarter(!!data.needsStarter);
        if (data.needsStarter && useStore.getState().model === "hermes")
          useStore.setState({ model: "" });
        setPhotoModel(data.models.find((m: { id: string }) => m.id === data.routes.vision));
      })
      .catch(() => { if (!controller.signal.aborted) setCatalog("failed"); });
    return () => controller.abort();
  }, [open, connected, offline, chatStatus, refresh]);
  const label = (value: string) => value
    .replace(/^Hermes · /, "")
    .replace(/ \(default\)$/, "")
    .replace(/^openai\/gpt-([0-9.]+)(.*)$/, (_, version, variant: string) =>
      "GPT-" + version + variant.replace(/-([a-z])/g, (_, c: string) => " " + c.toUpperCase()));
  const current = models.find((m) => m.id === (activeModel || defaultId));
  const setChatOpen = useStore((s) => s.setChatOpen);
  const queued = useQueue((q) => q.items);
  const phone = usePhone();
  const wide = useWide();

  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const composer = useRef<ComposerHandle>(null);
  const [conversation, setConversation] = useState(0);
  const stick = useRef(true);
  const settled = useRef(false);
  const userAt = useRef(0);
  const [away, setAway] = useState(false);

  const last = chat[chat.length - 1];
  const streaming = !!last?.streaming;
  const status = streaming
    ? last.activity
      ? "Working"
      : "Typing"
    : typing
      ? "Typing"
      : !connected
        ? "Not connected"
        : offline
          ? "Offline"
          : needsModel
            ? "Choose a model"
            : "Online";
  const lastMine = [...chat].reverse().find((m) => m.role === "me");

  // Messages present at mount render still; anything after springs in.
  const seen = useRef<Set<string> | null>(null);
  if (seen.current === null) seen.current = new Set(chat.map((m) => m.id));

  const distance = () => {
    const el = scroller.current;
    return el ? el.scrollHeight - el.scrollTop - el.clientHeight : 0;
  };
  const toBottom = (smooth: boolean) => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "instant" });
  };

  // Stay pinned to the newest message, but only if he was already at the bottom.
  const streamingRef = useRef(streaming);
  streamingRef.current = streaming;
  useLayoutEffect(() => {
    const el = scroller.current;
    const inner = content.current;
    if (!el || !inner) return;
    el.scrollTop = el.scrollHeight;
    const ro = new ResizeObserver(() => {
      if (stick.current) toBottom(settled.current && !streamingRef.current);
      else setAway(distance() > 24);
    });
    ro.observe(inner);
    // The composer and viewport can change height without resizing a reply.
    ro.observe(el);
    const t = window.setTimeout(() => (settled.current = true), 300);
    return () => {
      ro.disconnect();
      window.clearTimeout(t);
    };
  }, []);

  // Sending something is a clear sign he wants to see the answer.
  const lastId = last?.id;
  const lastRole = last?.role;
  useEffect(() => {
    if (lastRole === "me") {
      userAt.current = 0;
      stick.current = true;
      setAway(false);
      toBottom(true);
    }
  }, [lastId, lastRole]);
  useEffect(() => {
    if (queued.length) {
      stick.current = true;
      setAway(false);
    }
  }, [queued.length]);

  // Focus the composer when the panel opens (desktop only, so phones don't pop the keyboard).
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) {
      stick.current = true;
      setAway(false);
      const el = scroller.current;
      if (el) el.scrollTop = el.scrollHeight;
      if (!phone) window.setTimeout(() => composer.current?.focus(), 60);
    }
    wasOpen.current = open;
  }, [open, phone]);

  useEffect(
    () =>
      onComposerRequest(({ text }) => {
        if (text !== undefined) composer.current?.fill(text);
        else if (!phone) composer.current?.focus();
      }),
    [phone],
  );

  useHotkeys(
    {
      Escape: (e) => {
        if (wide || useStore.getState().paletteOpen) return;
        if ((e.target as Element | null)?.closest?.('[role="dialog"]')) return;
        setChatOpen(false);
      },
    },
    open,
  );

  // Only a scroll he made himself can unpin; our own scrolling (and smooth
  // scrolls in flight) never should.
  const markUser = () => (userAt.current = Date.now());
  const onScroll = () => {
    const d = distance();
    if (d < 32) {
      stick.current = true;
      setAway(false);
    } else if (Date.now() - userAt.current < 800) {
      stick.current = false;
      setAway(true);
    }
  };
  const jump = () => {
    userAt.current = 0;
    stick.current = true;
    setAway(false);
    toBottom(true);
  };

  const fill = (text: string) => composer.current?.fill(text);
  const empty = chat.length === 0 && !typing && queued.length === 0;

  return (
    <div className="flex h-full min-h-0 flex-col" data-chat-panel>
      <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line pl-4 pr-2.5">
        <Mark size={20} />
        <h2 className="text-base font-semibold">Chat</h2>
        <span className="flex items-center gap-1.5 text-xs text-t3" aria-live="polite" data-chat-status={status}>
          <span
            className={cn(
              "size-1.5 rounded-full transition-colors duration-150",
              status === "Offline" ? "bg-bad" : !connected || needsModel ? "bg-t3" : "bg-ok",
            )}
          />
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={status}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -3 }}
              transition={{ duration: 0.14, ease: easeOut }}
            >
              {status}
            </motion.span>
          </AnimatePresence>
        </span>
        <div className="ml-auto flex items-center gap-0.5">
          {live && <IconButton label="Chat access" onClick={() => window.dispatchEvent(new Event("logios:access"))}><ShieldCheck size={17} /></IconButton>}
          {(typing || streaming) && lastMine?.runId ? (
            <IconButton
              label="Stop reply"
              onClick={async () => {
                try {
                  const response = await fetch("/api/chat/runs/" + encodeURIComponent(lastMine.runId!) + "/stop", {
                    method: "POST",
                  });
                  if (!response.ok) throw Error();
                } catch {
                  useStore.getState().toast("Could not stop the reply.");
                }
              }}
            >
              <Square size={14} fill="currentColor" />
            </IconButton>
          ) : (
            live &&
            chat.length > 0 && (
              <IconButton
                label="New conversation"
                onClick={() => {
                  newConversation();
                  setConversation((current) => current + 1);
                }}
                data-new-conversation
                className="max-sm:size-10"
              >
                <SquarePen size={16} strokeWidth={1.5} />
              </IconButton>
            )
          )}
          <IconButton label="Close" shortcut="⌘J" onClick={() => setChatOpen(false)} className="max-sm:size-10">
            <X size={16} strokeWidth={1.5} />
          </IconButton>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scroller}
          onScroll={onScroll}
          onWheel={markUser}
          onTouchMove={markUser}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) markUser();
          }}
          onKeyDown={(e) => {
            if (["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"].includes(e.key))
              markUser();
          }}
          className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
          aria-live="polite"
          aria-relevant="additions"
        >
          <div ref={content} className="flex min-h-full flex-col justify-end px-4 pb-4 pt-5">
            {empty && connected && !offline && !needsModel && <Empty onFill={fill} offline={offline} />}
            {chat.map((m, i) => {
              const prev = chat[i - 1];
              const gap = !prev || m.at - prev.at > HOUR;
              const sameSender = prev && prev.role === m.role && !gap;
              return (
                <Fragment key={m.id}>
                  {gap && <Separator at={m.at} />}
                  <div className={cn(i === 0 || gap ? "mt-3" : sameSender ? "mt-2" : "mt-5")}>
                    <Message message={m} fresh={!seen.current!.has(m.id)} />
                  </div>
                </Fragment>
              );
            })}
            <AnimatePresence mode="popLayout" initial={false}>
              {typing && (
                <motion.div key="typing-slot" className="mt-5" exit={{ opacity: 0, transition: { duration: 0.1 } }}>
                  <Typing since={lastMine?.at ?? Date.now()} />
                </motion.div>
              )}
            </AnimatePresence>
            {queued.length > 0 && (
              <div className="mt-4">
                <AnimatePresence initial={false}>
                  {queued.map((q) => (
                    <QueuedMessage key={q.id} item={q} />
                  ))}
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <AnimatePresence>
            {away && (
              <motion.button
                key="jump"
                type="button"
                onClick={jump}
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1, transition: spring.snappy }}
                exit={{ opacity: 0, y: 6, scale: 0.97, transition: { duration: 0.12 } }}
                whileTap={{ scale: 0.95 }}
                data-jump-latest
                className="pointer-events-auto flex h-8 items-center gap-1.5 rounded-full bg-raise-3 pl-2.5 pr-3 text-xs font-medium text-t2 shadow-pop transition-colors duration-150 hover:text-t1"
              >
                <ArrowDown size={14} strokeWidth={1.75} aria-hidden />
                Jump to latest
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="shrink-0">
        {offline && connected && (
          <button className="block text-sm px-4 py-2 text-warn" onClick={() => settings()}>
            Chat unavailable · Check services
          </button>
        )}
        {needsModel && connected && !offline && (
          <button className="block text-left text-sm px-4 py-2 text-t2 hover:text-t1" onClick={() => settings("models")}>
            {missing || chatStatus === "unavailable" ? "Chat model unavailable" : "No chat model selected"} · <span className="underline">Open AI defaults</span>
          </button>
        )}
        {!connected && (
          <div className="p-4 mx-3 mb-4 rounded-xl border border-line bg-card">
            <Mark size={22} />
            <p className="mt-4 mb-2 font-medium">Connect a chat model</p>
            <p className="text-sm text-t2 mb-4">
              Set up a local model or connect a provider in AI defaults.
            </p>
            <button
              onClick={() => settings("models")}
              className="rounded-md bg-white text-black py-2 px-3 text-sm font-medium"
            >
              Open AI defaults
            </button>
          </div>
        )}
        {live && connected && (
          <div className="flex shrink-0 items-center gap-2 px-4 pb-2 text-sm text-t2">
            {models.length > 0 ? (
              <label className="relative flex min-w-0 items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 hover:bg-fill-2 focus-within:ring-1">
                <span className="text-xs">Model</span>
                <span className="truncate font-medium text-t1">
                  {current ? label(current.label) : activeModel ? "Unavailable" : "Choose model"}
                </span>
                <ChevronDown size={14} className="shrink-0" />
                <select
                  id="chat-model"
                  aria-label="Chat model"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  value={activeModel}
                  onChange={(event) => useStore.getState().chooseModel(event.target.value)}
                >
                  <option value="">Default · {label(models.find((m) => m.id === defaultId)?.label ?? "Off")}</option>
                  {missing && <option value={activeModel} disabled>Unavailable</option>}
                  {models.filter((m) => m.id !== defaultId || m.id === activeModel).map((m) => (
                    <option key={m.id} value={m.id} disabled={needsStarter && m.id === "hermes"}>
                      {m.id.startsWith("hermes:pick/") ? label(m.label) : m.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : catalog === "loading" ? <span>Loading models…</span> : null}
            {catalog === "failed" && (
              <button onClick={() => reload((n) => n + 1)} className="text-xs underline">Retry models</button>
            )}
            <button type="button" className="ml-auto shrink-0 text-xs hover:text-t1" onClick={() => settings("models")}>
              AI defaults
            </button>
          </div>
        )}
        {(activeModel ? activeModel.startsWith("chatgpt:") : planChat) && (
          <div className="px-4 pb-2"><PlanUsage /></div>
        )}
        {!live && !empty && connected && !offline && !needsModel && <Chips onFill={fill} />}
        <Composer
          key={conversation}
          ref={composer}
          phone={phone}
          connected={!!connected}
          offline={offline}
          needsModel={needsModel}
          photoModel={catalog === "ready" ? photoModel : undefined}
        />
      </div>
    </div>
  );
}
