import { PlanUsage } from "@/app/ChatGPTPlan";
import { settings } from "@/lib/services";
import { AnimatePresence, motion } from "motion/react";
import { Archive, ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronUp, Clock, PenLine } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { easeOut, spring, swap } from "@/lib/motion";
import { useStore } from "@/lib/store";
import type { Mail } from "@/lib/types";
import { AsciiMark, Avatar, Button, IconButton, Kbd, Mark, Spinner, Tip } from "@/ui";
import { BriefPoints, LiveBrief } from "./Brief";
import { Conversation, ConversationSkeleton } from "./Conversation";
import { ReplyEditor } from "./ReplyEditor";
import { archive, load, readerTime, resolve, snooze, useMailUi, visibleMails, writeReply } from "./mailUi";


export function Reader({ onStep }: { onStep: (delta: 1 | -1) => void }) {
  const tab = useStore((s) => s.mailTab);
  const selectedId = useStore((s) => s.selectedMailId);
  const mails = useStore((s) => s.mails);
  const handled = useStore((s) => s.handled);
  const live = useStore((s) => s.live);
  const setReaderOpen = useStore((s) => s.setReaderOpen);
  const project = useMailUi((s) => s.project);
  const list = useMemo(() => visibleMails(mails, tab, project), [mails, tab, project]);
  const index = list.findIndex((m) => m.id === selectedId);
  const mail = index >= 0 ? list[index] : null;

  // Fetch the conversation whenever the selection changes (no-op on sample data or once loaded).
  // The neighbours load too, a moment later, so J and K land on a finished page.
  useEffect(() => {
    if (!mail?.id) return;
    void load(mail.id);
    const t = window.setTimeout(() => {
      for (const n of [list[index + 1], list[index - 1]]) if (n) void load(n.id);
    }, 350);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mail?.id, live]);

  // Direction of travel: moving down the list brings content up from below.
  const prev = useRef({ id: mail?.id, index });
  const dir = useRef<1 | -1>(1);
  if (prev.current.id !== mail?.id) {
    dir.current = index >= prev.current.index ? 1 : -1;
    prev.current = { id: mail?.id, index };
  } else prev.current.index = index;

  const scroller = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
    setScrolled(false);
  }, [mail?.id]);

  const handledTotal = handled.reduce((n, g) => n + g.count, 0);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className={cn(
          "flex h-[52px] shrink-0 items-center gap-1 border-b px-3 transition-colors duration-200",
          scrolled ? "border-line" : "border-transparent",
        )}
      >
        <IconButton label="Back" className="sm:hidden" data-action="back" onClick={() => setReaderOpen(false)}>
          <ChevronLeft size={18} strokeWidth={1.5} />
        </IconButton>
        {mail && (
          <div className="flex items-center gap-0.5 max-sm:hidden">
            <IconButton
              label="Previous"
              shortcut="K"
              disabled={index <= 0}
              onClick={() => onStep(-1)}
              className="disabled:opacity-30"
            >
              <ChevronUp size={16} strokeWidth={1.5} />
            </IconButton>
            <IconButton
              label="Next"
              shortcut="J"
              disabled={index >= list.length - 1}
              onClick={() => onStep(1)}
              className="disabled:opacity-30"
            >
              <ChevronDown size={16} strokeWidth={1.5} />
            </IconButton>
            <span className="ml-1.5 text-xs tabular-nums text-t3">
              {index + 1} of {list.length}
            </span>
          </div>
        )}
        {mail && (
          <div className="ml-auto flex items-center gap-0.5">
            {live ? (
              <>
                {mail.url && (
                  <Tip label="Open in Logios" shortcut="O">
                    <motion.a
                      href={mail.url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Open in Logios"
                      data-action="open-Logios"
                      whileTap={{ scale: 0.92 }}
                      transition={spring.snappy}
                      className="grid size-[30px] shrink-0 place-items-center rounded-md text-t3 transition-colors duration-150 hover:bg-fill hover:text-t1"
                    >
                      <ArrowUpRight size={16} strokeWidth={1.5} />
                    </motion.a>
                  </Tip>
                )}
                <IconButton label="Waiting on them" shortcut="S" data-action="snooze" onClick={() => snooze(mail.id)}>
                  <Clock size={16} strokeWidth={1.5} />
                </IconButton>
                <IconButton label="Done" shortcut="E" data-action="archive" onClick={() => archive(mail.id)}>
                  <Check size={16} strokeWidth={1.5} />
                </IconButton>
              </>
            ) : (
              <>
                <IconButton
                  label="Snooze until Monday"
                  shortcut="S"
                  data-action="snooze"
                  onClick={() => snooze(mail.id)}
                >
                  <Clock size={16} strokeWidth={1.5} />
                </IconButton>
                <IconButton label="Archive" shortcut="E" data-action="archive" onClick={() => archive(mail.id)}>
                  <Archive size={16} strokeWidth={1.5} />
                </IconButton>
              </>
            )}
          </div>
        )}
      </div>

      <div
        ref={scroller}
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <AnimatePresence mode="popLayout" initial={false} custom={dir.current}>
          {mail ? (
            <motion.article
              key={mail.id}
              custom={dir.current}
              variants={swap}
              initial="enter"
              animate="center"
              exit="leave"
              className="mx-auto w-full max-w-[920px] px-10 pb-24 pt-5 max-md:px-6 max-sm:px-4 max-sm:pb-10 max-sm:pt-2"
            >
              <MailHeader mail={mail} live={live} />
              {live ? <LiveBody mail={mail} /> : <SampleBody mail={mail} />}
            </motion.article>
          ) : (
            <motion.div
              key={`empty-${tab}`}
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1, transition: { delay: 0.12, duration: 0.3, ease: easeOut } }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
              className="absolute inset-0 grid place-items-center pb-[52px]"
            >
              <div className="flex flex-col items-center gap-3">
                <AsciiMark rows={14} className="text-[8px] text-t4" />
                <p className="text-sm text-t3" data-empty>
                  {tab === "handled"
                    ? live
                      ? `${handledTotal} closed today.`
                      : `Hermes handled ${handledTotal} on its own today.`
                    : project && list.length === 0
                      ? `No ${project} mail here.`
                      : tab === "fyi"
                        ? "Nothing else to read."
                        : "Nothing needs you."}
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function MailHeader({ mail, live }: { mail: Mail; live: boolean }) {
  const where = mail.mailbox ?? mail.project;
  return (
    <>
      <h1 className="break-words text-2xl font-semibold tracking-tight text-balance text-t1">
        {mail.subject || "(no subject)"}
      </h1>

      <div className="mt-4 flex items-center gap-3">
        <Avatar name={mail.from} square={mail.service} size={32} />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-sm font-medium text-t1">{mail.from}</div>
          <div className="truncate text-xs text-t3">{mail.address}</div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-0.5 text-xs leading-tight tabular-nums">
          <span className="flex items-baseline gap-2">
            {mail.tag && (
              <span className={cn("font-medium", mail.tag.tone === "warn" ? "text-warn" : "text-t2")}>
                {mail.tag.label}
              </span>
            )}
            <span className="text-t3">{readerTime(mail.receivedAt)}</span>
          </span>
          {live && where && (
            <span className="max-w-[180px] truncate text-t3" data-mailbox>
              {where}
            </span>
          )}
        </div>
      </div>
    </>
  );
}

/* ---------------- Sample data: Hermes has already read everything ---------------- */

function SampleBody({ mail }: { mail: Mail }) {
  const [showOriginal, setShowOriginal] = useState(false);
  const { draft, decision } = mail;

  return (
    <>
      <div className="mt-8">
        <BriefPoints points={mail.brief} />
      </div>

      <div className="mt-4">
        {draft !== undefined ? (
          <ReplyEditor mail={{ ...mail, draft }} />
        ) : decision ? (
          <div className="flex flex-wrap gap-2 pt-2">
            <Button
              variant="solid"
              size="md"
              data-action="decision-primary"
              onClick={() => resolve(mail.id, "archived", decision.primaryDone)}
            >
              {decision.primary}
            </Button>
            <Button
              variant="soft"
              size="md"
              data-action="decision-secondary"
              onClick={() => resolve(mail.id, "archived", decision.secondaryDone)}
            >
              {decision.secondary}
            </Button>
          </div>
        ) : (
          <div className="pt-2">
            <Button variant="soft" size="md" data-action="archive-fyi" onClick={() => archive(mail.id)}>
              <Archive size={15} strokeWidth={1.5} />
              Archive
              <Kbd className="ml-0.5">E</Kbd>
            </Button>
          </div>
        )}
      </div>

      <div className="mt-8">
        <button
          type="button"
          data-action="original"
          aria-expanded={showOriginal}
          onClick={() => setShowOriginal((v) => !v)}
          className="-ml-1.5 flex h-7 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-t3 transition-colors duration-150 hover:text-t1"
        >
          {showOriginal ? "Hide original" : "Show original"}
          <motion.span animate={{ rotate: showOriginal ? 180 : 0 }} transition={spring.snappy} className="flex">
            <ChevronDown size={14} strokeWidth={1.5} />
          </motion.span>
        </button>
        <AnimatePresence initial={false}>
          {showOriginal && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1, transition: spring.smooth }}
              exit={{ height: 0, opacity: 0, transition: { duration: 0.16, ease: easeOut } }}
              className="overflow-hidden"
            >
              <p className="mt-3 whitespace-pre-line border-l border-line py-1 pl-4 text-sm leading-relaxed text-t2">
                {mail.body}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}

/* ---------------- Live: Logios conversation, Hermes on request ---------------- */

function LiveBody({ mail }: { mail: Mail }) {
  const { draft } = mail;
  const model = useStore((s) => s.overview?.mailModel);
  const draftWithHermes = useStore((s) => s.draftWithHermes);
  const failed = useMailUi((u) => !!u.loadFailed[mail.id]);
  const loaded = !!mail.loaded;
  const messages = mail.messages ?? [];

  return (
    <>
      <div className="mt-8">
        {model && <LiveBrief mail={mail} />}
        <button className="mt-2 text-left text-xs text-t2 hover:text-t1 break-all" onClick={() => settings("models")}>
          {model ? "Summaries and drafts · " + model : "Choose a model for summaries and drafts"} ↗
        </button>
        {model?.startsWith("ChatGPT · ") && <div><PlanUsage /></div>}
      </div>

      <div className="mt-4">
        <AnimatePresence mode="popLayout" initial={false}>
          {draft !== undefined ? (
            <motion.div
              key="editor"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0, transition: spring.smooth }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
            >
              <ReplyEditor mail={{ ...mail, draft }} />
            </motion.div>
          ) : (
            <motion.div
              key="actions"
              className="flex flex-wrap gap-2"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
            >
              {model && <Button
                variant="solid"
                size="md"
                data-action="draft-hermes"
                disabled={mail.drafting}
                onClick={() => void draftWithHermes(mail.id)}
              >
                {mail.drafting ? <Spinner size={12} className="border-black/20 border-t-black/80" /> : <Mark size={14} fill="currentColor" />}
                {mail.drafting ? "Writing a reply" : "Draft with AI"}
                {!mail.drafting && <Kbd className="ml-0.5 bg-black/10 text-black/50">D</Kbd>}
              </Button>}
              <Button variant="soft" size="md" data-action="write-reply" onClick={() => writeReply(mail.id)}>
                <PenLine size={15} strokeWidth={1.5} />
                Write reply
                <Kbd className="ml-0.5">R</Kbd>
              </Button>
              <Button variant="ghost" size="md" data-action="done" onClick={() => archive(mail.id)}>
                <Check size={15} strokeWidth={1.5} />
                Done
                <Kbd className="ml-0.5">E</Kbd>
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="mt-8">
        <AnimatePresence mode="wait" initial={false}>
          {!loaded && failed ? (
            <motion.div
              key="failed"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.24, ease: easeOut } }}
            >
              <div className="mb-3 flex items-center gap-2 text-sm text-t3" data-load-failed>
                <span>Logios didn't send the conversation.</span>
                <Button variant="ghost" onClick={() => void load(mail.id)}>
                  Try again
                </Button>
              </div>
              <Conversation
                mail={mail}
                messages={[
                  {
                    id: `${mail.id}-preview`,
                    kind: "incoming",
                    sender: mail.from,
                    at: mail.receivedAt,
                    text: mail.body || mail.summary,
                  },
                ]}
              />
            </motion.div>
          ) : !loaded ? (
            // Held back a beat: a conversation that arrives fast never flashes a skeleton.
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { delay: 0.22, duration: 0.2 } }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
            >
              <ConversationSkeleton />
            </motion.div>
          ) : (
            <motion.div
              key="thread"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.24, ease: easeOut } }}
            >
              {messages.length > 0 ? (
                <Conversation mail={mail} messages={messages} />
              ) : (
                <Conversation
                  mail={mail}
                  messages={[
                    {
                      id: `${mail.id}-body`,
                      kind: "incoming",
                      sender: mail.from,
                      at: mail.receivedAt,
                      text: mail.body || mail.summary,
                    },
                  ]}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
