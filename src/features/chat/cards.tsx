import { Check, ChevronRight } from "lucide-react";
import { motion, type Variants } from "motion/react";
import { useMemo } from "react";
import { cn } from "@/lib/cn";
import { ago, mailTime, percent, when } from "@/lib/format";
import { paceOf } from "@/lib/limits";
import { usePhone } from "@/lib/media";
import { easeOut } from "@/lib/motion";
import { useStore } from "@/lib/store";
import type { Mail, Thread } from "@/lib/types";
import { Avatar, Meter, ProviderIcon, Spinner } from "@/ui";

/** Card rows reveal one after another once the card itself has landed. */
export const cardVariants: Variants = {
  hidden: { opacity: 0, y: 6 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.28, ease: easeOut, delayChildren: 0.06, staggerChildren: 0.045 },
  },
};
const rowVariants: Variants = {
  hidden: { opacity: 0, x: -4 },
  show: { opacity: 1, x: 0, transition: { duration: 0.24, ease: easeOut } },
};

function Card({ children, className, ...rest }: { children: React.ReactNode; className?: string } & Record<string, unknown>) {
  return (
    <motion.div
      variants={cardVariants}
      className={cn("mt-2.5 overflow-hidden rounded-xl border border-line-2 bg-bg", className)}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

function Row({
  onClick,
  children,
  label,
  ...data
}: {
  onClick: () => void;
  children: React.ReactNode;
  label: string;
} & Record<`data-${string}`, string>) {
  return (
    <motion.button
      type="button"
      variants={rowVariants}
      onClick={onClick}
      aria-label={label}
      className="group/row relative flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150 hover:bg-hover focus-visible:bg-hover focus-visible:outline-none active:bg-sel [&+&]:border-t [&+&]:border-line max-sm:py-3"
      {...data}
    >
      {children}
      <ChevronRight
        size={14}
        strokeWidth={1.5}
        aria-hidden
        className="-ml-1 shrink-0 text-t4 opacity-0 transition-opacity duration-150 group-hover/row:opacity-100 group-focus-visible/row:opacity-100"
      />
    </motion.button>
  );
}

function Footer({ left, action, onAction }: { left?: string; action: string; onAction: () => void }) {
  return (
    <motion.div
      variants={rowVariants}
      className="flex h-9 items-center justify-between border-t border-line pl-3 pr-1.5 text-xs text-t3"
    >
      <span className="tabular-nums">{left}</span>
      <button
        type="button"
        onClick={onAction}
        className="h-7 rounded-md px-2 font-medium text-t2 transition-colors duration-150 hover:bg-fill hover:text-t1"
      >
        {action}
      </button>
    </motion.div>
  );
}

/** On phones the chat covers everything, so jumping to a view also closes it. */
function useJump() {
  const phone = usePhone();
  const setChatOpen = useStore((s) => s.setChatOpen);
  return (fn: () => void) => {
    fn();
    if (phone) setChatOpen(false);
  };
}

/* ---------------- Mails ---------------- */

export function MailsCard({ mailIds, more }: { mailIds: string[]; more?: number }) {
  const allMails = useStore((s) => s.mails);
  const openMail = useStore((s) => s.openMail);
  const go = useStore((s) => s.go);
  const jump = useJump();
  const mails = useMemo(
    () => mailIds.map((id) => allMails.find((m) => m.id === id)).filter((m): m is Mail => !!m && m.state === "open"),
    [mailIds, allMails],
  );

  if (mails.length === 0) {
    return (
      <motion.p variants={cardVariants} className="mt-2 flex items-center gap-1.5 text-sm text-t3">
        <Check size={14} strokeWidth={1.75} className="text-t3" aria-hidden />
        All dealt with since.
      </motion.p>
    );
  }

  return (
    <Card data-card="mails">
      {mails.map((m) => (
        <Row key={m.id} label={`${m.subject}, from ${m.from}`} onClick={() => jump(() => openMail(m.id))} data-mail-id={m.id}>
          <Avatar name={m.from} square={m.service} size={26} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm text-t1">{m.subject}</span>
            <span className="block truncate text-xs text-t3">{m.from}</span>
          </span>
          {m.tag ? (
            <span className={cn("shrink-0 text-xs tabular-nums", m.tag.tone === "warn" ? "text-warn" : "text-t3")}>
              {m.tag.label}
            </span>
          ) : (
            <span className="shrink-0 text-xs tabular-nums text-t4">{mailTime(m.receivedAt)}</span>
          )}
        </Row>
      ))}
      {more ? <Footer left={`+${more} more`} action="Open mail" onAction={() => jump(() => go("mail"))} /> : null}
    </Card>
  );
}

/* ---------------- Threads ---------------- */

export function ThreadStatus({ status }: { status: Thread["status"] }) {
  return (
    <span className="grid size-4 shrink-0 place-items-center" aria-label={status === "running" ? undefined : status}>
      {status === "running" ? (
        <Spinner size={12} />
      ) : status === "waiting" ? (
        <span className="size-[7px] rounded-full bg-warn" />
      ) : (
        <Check size={14} strokeWidth={2} className="text-t2" />
      )}
    </span>
  );
}

export function ThreadsCard({ threadIds, more }: { threadIds: string[]; more?: string }) {
  const allThreads = useStore((s) => s.threads);
  const go = useStore((s) => s.go);
  const jump = useJump();
  const threads = useMemo(
    () => threadIds.map((id) => allThreads.find((t) => t.id === id)).filter((t): t is Thread => !!t),
    [threadIds, allThreads],
  );
  if (threads.length === 0) {
    return <motion.p variants={cardVariants} className="mt-2 text-sm text-t3">Those threads are gone.</motion.p>;
  }
  return (
    <Card data-card="threads">
      {threads.map((t) => (
        <Row key={t.id} label={t.title} onClick={() => jump(() => go("code"))} data-thread-id={t.id}>
          <ThreadStatus status={t.status} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm text-t1">{t.title}</span>
            <span className="block truncate text-xs text-t3">
              {t.status === "waiting" && t.note ? (
                <span className="text-warn">{t.note}</span>
              ) : (
                <>
                  {t.project} · {t.model}
                </>
              )}
            </span>
          </span>
          <span className="shrink-0 text-xs tabular-nums text-t4">
            {t.status === "running" ? "now" : ago(t.updatedAt)}
          </span>
        </Row>
      ))}
      {more ? <Footer left={more} action="Open code" onAction={() => jump(() => go("code"))} /> : null}
    </Card>
  );
}

/* ---------------- Limit ---------------- */

export function LimitCard({ subscriptionId, windowId }: { subscriptionId: string; windowId: string }) {
  const sub = useStore((s) => s.subscriptions.find((x) => x.id === subscriptionId));
  const win = sub?.windows.find((w) => w.id === windowId);
  if (!sub || !win) {
    return <motion.p variants={cardVariants} className="mt-2 text-sm text-t3">That subscription was removed.</motion.p>;
  }
  const pace = paceOf(win);
  const tone = win.used >= 0.9 ? "bad" : pace.ahead ? "warn" : "default";
  return (
    <Card data-card="limit" className="px-3.5 pb-3.5 pt-3">
      <div className="flex items-baseline gap-2">
        <span className="flex min-w-0 items-center gap-2 text-sm">
          <ProviderIcon provider={sub.provider} color={sub.color} />
          <span className="truncate font-medium text-t1">{sub.name}</span>
          <span className="truncate text-t3">{win.label}</span>
        </span>
        <span className="ml-auto text-xl font-medium tabular-nums tracking-tight text-t1">
          {percent(win.used)}
          <span className="ml-1 text-xs font-normal tracking-normal text-t3">used</span>
        </span>
      </div>
      <Meter value={win.used} pace={pace.elapsed} tone={tone} className="mt-3" />
      <div className="mt-2.5 flex items-center justify-between text-xs tabular-nums">
        {pace.runsOutAt ? (
          <span className="text-warn">Runs out {when(pace.runsOutAt)}</span>
        ) : (
          <span className="text-t3">On pace</span>
        )}
        <span className="text-t3">{win.resetsAt ? `Resets ${when(win.resetsAt)}` : "Not started"}</span>
      </div>
    </Card>
  );
}
