import { Archive, Check, GitPullRequest, SquareTerminal } from "lucide-react";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { easeOut, spring } from "@/lib/motion";
import { needsQueue, unloadedNeeds, useStore, type QueueItem } from "@/lib/store";
import type { Mail, Thread } from "@/lib/types";
import { Avatar, Button, Card, CardHeader, IconButton, Ticker } from "@/ui";
import { SourceNote, useSourceDown } from "./sources";

/** Rows beyond this fold behind "Show N more". */
const FOLD = 8;

type Custom = { first: boolean; i: number };

/**
 * First paint: rows rise in with a short stagger. Later arrivals (undo) open
 * their height so the list makes room. Leaving rows fade and collapse, and
 * everything below closes up in normal flow.
 */
const rowVariants: Variants = {
  hidden: ({ first }: Custom) => (first ? { opacity: 0, y: 6 } : { opacity: 0, height: 0 }),
  show: ({ first, i }: Custom) => ({
    opacity: 1,
    y: 0,
    height: "auto",
    transition: first ? { duration: 0.32, ease: easeOut, delay: 0.08 + Math.min(i, 8) * 0.03 } : spring.smooth,
  }),
  exit: {
    opacity: 0,
    height: 0,
    transition: { height: { duration: 0.22, ease: easeOut }, opacity: { duration: 0.12 } },
  },
};

function Row({
  data,
  onOpen,
  leading,
  line1,
  line2,
  trailing,
  actions,
}: {
  data: Record<string, string>;
  onOpen: () => void;
  leading: React.ReactNode;
  line1: React.ReactNode;
  line2: React.ReactNode;
  trailing?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="group relative" {...data}>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors duration-150 group-focus-within:bg-card-hover group-hover:bg-card-hover focus-visible:outline-offset-[-2px] max-sm:px-4"
      >
        {leading}
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2 text-base">{line1}</span>
          <span className="mt-0.5 block truncate text-sm text-t2">{line2}</span>
        </span>
        {trailing && (
          <span className="shrink-0 self-start pt-0.5 text-xs tabular-nums transition-opacity duration-150 [@media(hover:hover)]:group-hover:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-0">
            {trailing}
          </span>
        )}
      </button>
      {actions && (
        // Overlays the right edge on hover; the row underneath never reflows.
        <div className="pointer-events-none absolute inset-y-0 right-0 hidden items-center gap-1 bg-[linear-gradient(to_right,transparent,var(--color-card-hover)_28px)] pl-10 pr-4 opacity-0 transition-opacity duration-150 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 [@media(hover:hover)]:flex">
          {actions}
        </div>
      )}
    </div>
  );
}

function MailRow({ mail }: { mail: Mail }) {
  const openMail = useStore((s) => s.openMail);
  const resolveMail = useStore((s) => s.resolveMail);
  const live = useStore((s) => s.live);
  const primary = live ? "Open" : mail.draft ? "Review reply" : mail.decision ? "Decide" : "Open";
  // Live mail has no tag; where it came from is the useful hint instead.
  const where = mail.project ?? mail.mailbox;
  return (
    <Row
      data={{ "data-queue-id": mail.id, "data-kind": "mail" }}
      onOpen={() => openMail(mail.id)}
      leading={<Avatar name={mail.from} square={mail.service} />}
      line1={
        <>
          <span className="shrink-0 whitespace-nowrap font-medium text-t1">{mail.from}</span>
          <span className="min-w-0 truncate text-t3">{mail.subject}</span>
        </>
      }
      line2={mail.summary || <span className="text-t3">No preview</span>}
      trailing={
        mail.tag ? (
          <span className={mail.tag.tone === "warn" ? "text-warn" : "text-t3"}>{mail.tag.label}</span>
        ) : where ? (
          <span className="text-t3">{where}</span>
        ) : undefined
      }
      actions={
        <>
          <Button variant="soft" data-action="open" onClick={() => openMail(mail.id)}>
            {primary}
          </Button>
          <IconButton
            label={live ? "Done" : "Archive"}
            data-action="archive"
            onClick={() => resolveMail(mail.id, "archived", live ? "Marked done" : "Archived")}
          >
            <Archive size={16} strokeWidth={1.5} />
          </IconButton>
        </>
      }
    />
  );
}

function ThreadRow({ thread }: { thread: Thread }) {
  const go = useStore((s) => s.go);
  const Icon = thread.pr ? GitPullRequest : SquareTerminal;
  return (
    <Row
      data={{ "data-queue-id": thread.id, "data-kind": "thread" }}
      onOpen={() => go("code")}
      leading={
        <span aria-hidden className="grid size-[30px] shrink-0 place-items-center rounded-[26%] bg-fill text-t2">
          <Icon size={16} strokeWidth={1.5} />
        </span>
      }
      line1={<span className="min-w-0 truncate font-medium text-t1">{thread.title}</span>}
      line2={
        <>
          <span className="text-t3">{thread.project} · </span>
          {thread.note}
        </>
      }
      actions={
        <Button variant="soft" data-action="open" onClick={() => go("code")}>
          Open
        </Button>
      }
    />
  );
}

/**
 * `needsQueue` re-interleaves mail and threads on every change, so removing one
 * row would shuffle others. Keep every id's first-seen slot instead: a removal
 * only closes the gap, and an undo puts the row back where it was.
 */
function useStableOrder(items: QueueItem[]) {
  const seen = useRef<string[]>([]);
  return useMemo(() => {
    const order = [...seen.current];
    items.forEach((item, i) => {
      if (order.includes(item.id)) return;
      const before = i > 0 ? order.indexOf(items[i - 1].id) : -1;
      order.splice(before + 1, 0, item.id);
    });
    seen.current = order;
    const byId = new Map(items.map((item) => [item.id, item]));
    return order.flatMap((id) => byId.get(id) ?? []);
  }, [items]);
}

export function Queue() {
  const mails = useStore((s) => s.mails);
  const threads = useStore((s) => s.threads);
  const items = useStableOrder(useMemo(() => needsQueue(mails, threads), [mails, threads]));
  const unloaded = useStore(unloadedNeeds);
  const [expanded, setExpanded] = useState(false);
  const mailDown = useSourceDown("mail");

  // Rows present on first paint rise in; anything added later opens up instead.
  const first = useRef(true);
  useEffect(() => {
    first.current = false;
  }, []);

  const shown: QueueItem[] = expanded || items.length <= FOLD + 1 ? items : items.slice(0, FOLD);
  const hidden = items.length - shown.length;

  return (
    <Card flush aria-label="Need you" role="region" className="overflow-hidden" data-card="queue">
      <CardHeader
        title="Need you"
        count={items.length > 0 ? <Ticker value={items.length + unloaded} /> : undefined}
        action={mailDown ? <SourceNote id="mail" /> : undefined}
        className="box-content px-5 pb-1.5 pt-5 max-sm:px-4"
      />
      <ul className="pb-2">
        <AnimatePresence initial={true}>
          {shown.map((item, i) => (
            <motion.li
              key={item.id}
              layout="position"
              transition={{ layout: spring.smooth }}
              custom={{ first: first.current, i }}
              variants={rowVariants}
              initial="hidden"
              animate="show"
              exit="exit"
              className="overflow-hidden"
            >
              {item.kind === "mail" && item.mail ? <MailRow mail={item.mail} /> : item.thread ? <ThreadRow thread={item.thread} /> : null}
            </motion.li>
          ))}
        </AnimatePresence>
        <AnimatePresence>
          {items.length === 0 && (
            <motion.li
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { delay: 0.18, duration: 0.2 } }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
              className="flex h-12 items-center gap-3 px-5 text-sm text-t3 max-sm:px-4"
              data-queue-empty
            >
              <span className="grid w-[30px] shrink-0 place-items-center">
                <Check size={16} strokeWidth={1.5} aria-hidden />
              </span>
              Nothing needs you.
            </motion.li>
          )}
        </AnimatePresence>
        {hidden > 0 && (
          <li>
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="flex h-10 w-full items-center px-5 text-left text-sm text-t3 transition-colors duration-150 hover:bg-card-hover hover:text-t1 max-sm:px-4"
            >
              Show {hidden} more
            </button>
          </li>
        )}
      </ul>
    </Card>
  );
}
