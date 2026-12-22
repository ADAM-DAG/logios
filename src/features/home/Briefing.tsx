import { AnimatePresence, motion } from "motion/react";
import { Banknote, CalendarDays, Check, CircleDot, Hourglass, RefreshCw, Reply } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { ago, clock } from "@/lib/format";
import { collapse, easeOut, spring } from "@/lib/motion";
import { mailCount, useStore } from "@/lib/store";
import type { DigestItem } from "@/lib/types";
import { Button, Card, IconButton, Mark, Tip } from "@/ui";
import { useNow } from "./useNow";

const DAY = 24 * 3600e3;
const dayStart = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

const KIND = {
  reply: { icon: Reply, label: "Waiting for your reply" },
  money: { icon: Banknote, label: "Money" },
  deadline: { icon: Hourglass, label: "Deadline" },
  appointment: { icon: CalendarDays, label: "Appointment" },
  other: { icon: CircleDot, label: "Needs a look" },
} as const;

/** "Today 12:45", "Tomorrow", "Wed 2 Dec": and how urgent that is. */
function dueLabel(due: number, now: number) {
  const days = Math.round((dayStart(due) - dayStart(now)) / DAY);
  const d = new Date(due);
  const hasTime = d.getHours() !== 0 || d.getMinutes() !== 0;
  const time = hasTime ? ` ${clock(due)}` : "";
  if (due < now && days <= 0 && (!hasTime || days < 0)) return { text: days === 0 ? "Today" : "Overdue", tone: "bad" as const };
  if (days === 0) return { text: `Today${time}`, tone: "warn" as const };
  if (days === 1) return { text: `Tomorrow${time}`, tone: "warn" as const };
  const date = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  return { text: `${date}${time}`, tone: days <= 3 ? ("warn" as const) : ("neutral" as const) };
}

// Ask for a fresh briefing at most once per page load, and only when the last one is old.
const STALE = 8 * 3600e3;
let autoAsked = false;

function Row({ item, now, first }: { item: DigestItem; now: number; first: boolean }) {
  const live = useStore((s) => s.live);
  const loaded = useStore((s) => s.mails.some((m) => m.id === item.id));
  const hasDraft = useStore((s) => !!s.mails.find((m) => m.id === item.id)?.draft?.trim());
  const openMail = useStore((s) => s.openMail);
  const resolveMail = useStore((s) => s.resolveMail);
  const draftWithHermes = useStore((s) => s.draftWithHermes);
  const { icon: Icon, label } = KIND[item.kind];
  const due = item.due ? dueLabel(item.due, now) : undefined;

  const open = () => {
    if (loaded) openMail(item.id);
    else if (item.url) window.open(item.url, "_blank", "noopener,noreferrer");
  };
  const draft = () => {
    if (live && !hasDraft) void draftWithHermes(item.id);
    openMail(item.id);
  };

  return (
    <motion.li
      layout="position"
      variants={collapse}
      initial={first ? false : "hidden"}
      animate="show"
      exit="exit"
      transition={spring.smooth}
      className="group relative overflow-hidden"
      data-digest-id={item.id}
    >
      <button
        type="button"
        onClick={open}
        className="flex w-full items-start gap-3.5 px-5 py-3 text-left transition-colors duration-150 hover:bg-card-hover focus-visible:outline-offset-[-2px] max-sm:px-4"
      >
        <Tip label={label} side="left">
          <span className="mt-0.5 grid size-[30px] shrink-0 place-items-center rounded-lg bg-fill text-t2">
            <Icon size={15} strokeWidth={1.6} />
          </span>
        </Tip>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-medium text-t1">{item.title}</span>
          <span className="mt-0.5 line-clamp-2 text-sm text-t3">{item.why}</span>
        </span>
        {due && (
          <span
            className={cn(
              "mt-0.5 shrink-0 whitespace-nowrap text-sm tabular-nums transition-opacity duration-150 group-hover:opacity-0 group-focus-within:opacity-0",
              due.tone === "bad" ? "text-bad" : due.tone === "warn" ? "text-warn" : "text-t3",
            )}
          >
            {due.text}
          </span>
        )}
      </button>
      {/* Actions sit over the right edge on hover, so nothing shifts. */}
      <div className="pointer-events-none absolute inset-y-0 right-4 flex items-center gap-1.5 bg-card-hover pl-3 opacity-0 shadow-[-18px_0_14px_var(--color-card-hover)] transition-opacity duration-150 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 max-sm:hidden [@media(hover:none)]:hidden">
        {loaded && (item.kind === "reply" || hasDraft) && (
          <Button variant="solid" onClick={draft} data-action="draft">
            {hasDraft ? "Review reply" : "Draft reply"}
          </Button>
        )}
        <Button variant="soft" onClick={open} data-action="open">
          Open
        </Button>
        {loaded && (
          <IconButton
            label={live ? "Done" : "Archive"}
            data-action="done"
            onClick={() => resolveMail(item.id, "archived", live ? "Marked done" : "Archived")}
          >
            <Check size={16} strokeWidth={1.5} />
          </IconButton>
        )}
      </div>
    </motion.li>
  );
}

function Skeleton() {
  return (
    <ul aria-hidden className="pb-2">
      {[72, 58, 66, 49, 61].map((w, i) => (
        <li key={i} className="flex items-start gap-3.5 px-5 py-3 max-sm:px-4">
          <span className="size-[30px] shrink-0 rounded-lg bg-fill" />
          <span className="flex-1 space-y-2 pt-1">
            <motion.span
              className="block h-3 rounded bg-fill"
              style={{ width: `${w}%` }}
              animate={{ opacity: [0.5, 1, 0.5] }}
              transition={{ duration: 1.6, repeat: Infinity, delay: i * 0.12, ease: "easeInOut" }}
            />
            <span className="block h-2.5 rounded bg-fill/60" style={{ width: `${w + 18}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The first read of the day: Hermes goes through the inbox and picks out the
 * few things that actually need him, each with what to do and by when.
 */
export function Briefing() {
  const digest = useStore((s) => s.digest);
  const state = useStore((s) => s.digestState);
  const live = useStore((s) => s.live);
  const mails = useStore((s) => s.mails);
  const refreshDigest = useStore((s) => s.refreshDigest);
  const hermesDown = useStore((s) => s.live && s.sources.hermes?.ok === false);
  const total = useStore((s) => mailCount(s, "needs"));
  const go = useStore((s) => s.go);
  const now = useNow();
  const loading = state === "loading";

  // Anything he has dealt with since the briefing was written drops out.
  const items = useMemo(() => {
    const byId = new Map(mails.map((m) => [m.id, m]));
    return (digest?.items ?? []).filter((i) => {
      const m = byId.get(i.id);
      return !m || m.state === "open";
    });
  }, [digest, mails]);

  // First time, or a briefing from yesterday: ask once, quietly.
  useEffect(() => {
    if (!live || autoAsked || loading || hermesDown) return;
    if (digest && Date.now() - digest.at < STALE) return;
    autoAsked = true;
    void refreshDigest();
  }, [live, digest, loading, hermesDown, refreshDigest]);

  // Seconds since Hermes started, so a long read doesn't look stuck.
  const startedAt = useRef(0);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!loading) return;
    startedAt.current = Date.now();
    setElapsed(0);
    const t = window.setInterval(() => setElapsed(Math.round((Date.now() - startedAt.current) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, [loading]);

  const first = useRef(true);
  useEffect(() => {
    first.current = false;
  }, []);

  return (
    <Card flush role="region" aria-label="Briefing" className="overflow-hidden" data-card="briefing">
      <div className="flex h-6 items-center gap-2 box-content px-5 pt-5 max-sm:px-4">
        <Mark size={16} />
        <h2 className="text-base font-medium">Briefing</h2>
        <span className="ml-auto flex items-center gap-1 text-xs text-t3">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={loading ? "loading" : "idle"}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="tabular-nums"
            >
              {loading
                ? `Reading your inbox${elapsed >= 4 ? ` · ${elapsed}s` : ""}`
                : digest
                  ? `Updated ${ago(digest.at, now) === "now" ? "just now" : `${ago(digest.at, now)} ago`}`
                  : ""}
            </motion.span>
          </AnimatePresence>
          <IconButton
            label="Read the inbox again"
            disabled={loading}
            onClick={() => void refreshDigest()}
            data-action="refresh-digest"
            className="-mr-2"
          >
            <motion.span
              className="flex"
              animate={loading ? { rotate: 360 } : { rotate: 0 }}
              transition={loading ? { duration: 1.1, repeat: Infinity, ease: "linear" } : { duration: 0 }}
            >
              <RefreshCw size={14} strokeWidth={1.6} />
            </motion.span>
          </IconButton>
        </span>
      </div>

      {digest ? (
        <>
          <motion.p
            key={digest.at}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.3, ease: easeOut } }}
            className="px-5 pb-3 pt-3 text-xl font-medium tracking-tight text-t1 max-sm:px-4"
          >
            {items.length === 0 ? "Nothing needs you." : digest.headline}
          </motion.p>
          <ul className={cn("transition-opacity duration-300", loading && "opacity-60")}>
            <AnimatePresence initial={false}>
              {items.map((item) => (
                <Row key={item.id} item={item} now={now} first={first.current} />
              ))}
            </AnimatePresence>
          </ul>
          <div className="mt-1 flex min-h-11 items-center gap-3 border-t border-line px-5 py-2 text-sm text-t3 max-sm:px-4">
            <span className="min-w-0 flex-1">{digest.rest}</span>
            <Button variant="ghost" onClick={() => go("mail")} className="-mr-2.5 shrink-0" data-action="open-inbox">
              All {total} open
            </Button>
          </div>
        </>
      ) : loading ? (
        <div className="pt-3">
          <Skeleton />
        </div>
      ) : (
        <div className="flex min-h-16 flex-wrap items-center gap-3 px-5 pb-4 pt-3 text-sm text-t3 max-sm:px-4">
          {state === "error" || hermesDown ? "The briefing is unavailable." : "No briefing yet."}
          <Button onClick={() => void refreshDigest()} data-action="retry-digest">
            {state === "error" ? "Try again" : "Refresh inbox"}
          </Button>
        </div>
      )}
    </Card>
  );
}
