import { AnimatePresence, LayoutGroup, motion, type Variants } from "motion/react";
import { ChevronRight } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { cn } from "@/lib/cn";
import { mailTime } from "@/lib/format";
import { easeOut, spring } from "@/lib/motion";
import { openMails, useStore, type MailTab } from "@/lib/store";
import type { HandledGroup, Mail } from "@/lib/types";
import { Avatar, Button, Segmented } from "@/ui";
import { DAY_LABELS, dayGroup, resolveAll, tifmailOrigin, useMailUi, visibleMails, type ExitKind } from "./mailUi";

const PROJECT_ORDER = ["Personal"];

export function MailList() {
  const tab = useStore((s) => s.mailTab);
  const setTab = useStore((s) => s.setMailTab);
  const mails = useStore((s) => s.mails);
  const handled = useStore((s) => s.handled);
  const live = useStore((s) => s.live);
  const mailCounts = useStore((s) => s.mailCounts);
  const feed = useStore((s) => s.sources.mail);
  const selected = useStore((s) => s.selectedMailId);
  const project = useMailUi((s) => s.project);

  const needs = openMails(mails, "needs");
  const fyi = openMails(mails, "fyi");
  const inTab = tab === "fyi" ? fyi : tab === "needs" ? needs : [];
  const visible = useMemo(() => visibleMails(mails, tab, project), [mails, tab, project]);
  const handledCount = handled.reduce((n, g) => n + g.count, 0);

  // Logios's true totals. Mail resolved here since the last refresh is still in
  // the local list (not open); take it off until the server catches up.
  const total = (bucket: "needs" | "fyi", open: number) => {
    if (!live || !mailCounts) return open;
    const closedHere = mails.filter((m) => m.bucket === bucket && m.state !== "open").length;
    return Math.max(open, mailCounts[bucket] - closedHere);
  };
  const needsTotal = total("needs", needs.length);
  const fyiTotal = total("fyi", fyi.length);

  // Projects that occur in this tab. The filter only shows when there is a choice.
  const projects = useMemo(() => {
    const set = new Set(inTab.map((m) => m.project).filter((p): p is string => !!p));
    if (project) set.add(project);
    return [...set].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  }, [inTab, project]);
  const showFilter = projects.length > 1 || (project !== null && projects.length > 0);

  // Keep the selection inside what the list shows (tab switch, filter change, bulk clear).
  useEffect(() => {
    if (tab === "handled" || visible.length === 0) return;
    if (!selected || !visible.some((m) => m.id === selected)) {
      useStore.setState({ selectedMailId: visible[0].id });
    }
  }, [tab, visible, selected]);

  const newsletters = tab === "fyi" ? visible.filter((m) => m.bulk) : [];
  const bulkActions = tab === "fyi" && visible.length > 0;
  const capped = live && tab !== "handled" && !project ? (tab === "fyi" ? fyiTotal : needsTotal) - inTab.length : 0;
  const origin = useMemo(() => (capped > 0 ? tifmailOrigin(mails) : null), [capped, mails]);

  const clearable = live && newsletters.length > 0 && newsletters.length < visible.length;
  const clearNewsletters = () =>
    resolveAll(
      newsletters.map((m) => m.id),
      newsletters.length === 1 ? "1 newsletter marked done" : `${newsletters.length} newsletters marked done`,
    );

  // FYI's bulk action sits in the header, or beside the project filter when there is one.
  const bulk = (
    <Button
      variant="ghost"
      data-action="archive-all"
      className="ml-auto"
      onClick={() =>
        resolveAll(
          visible.map((m) => m.id),
          live ? `${visible.length} marked done` : `${visible.length} archived`,
        )
      }
    >
      {live ? "Mark all done" : "Archive all"}
    </Button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-2 pl-4 pr-3 max-sm:pl-3">
        <Segmented
          size="sm"
          value={tab}
          onChange={setTab}
          items={[
            { value: "needs", label: "Need you", count: needsTotal },
            { value: "fyi", label: "FYI", count: fyiTotal },
            { value: "handled", label: "Handled", count: handledCount },
          ]}
        />
        {bulkActions && !showFilter && bulk}
      </header>

      <AnimatePresence initial={false}>
        {showFilter && tab !== "handled" && (
          <motion.div
            key="tools"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1, transition: spring.smooth }}
            exit={{ height: 0, opacity: 0, transition: { duration: 0.14, ease: easeOut } }}
            className="shrink-0 overflow-hidden"
          >
            <div className="flex h-9 items-center gap-1 pb-2 pl-4 pr-3 max-sm:pl-3">
              {
                <div
                  role="radiogroup"
                  aria-label="Project"
                  className="flex min-w-0 items-center gap-0.5 overflow-x-auto no-scrollbar"
                >
                  {[null, ...projects].map((p) => (
                    <FilterChip
                      key={p ?? "all"}
                      label={p ?? "All"}
                      active={project === p}
                      onClick={() => useMailUi.setState({ project: p })}
                    />
                  ))}
                </div>
              }
              {bulkActions && bulk}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-mail-scroll>
        <AnimatePresence initial={false}>
          {live && feed && !feed.ok && (
            <motion.p
              key="feed"
              data-feed-error
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1, transition: spring.smooth }}
              exit={{ height: 0, opacity: 0, transition: { duration: 0.14 } }}
              className="overflow-hidden"
            >
              <span className="flex gap-2 px-5 pb-2 text-xs text-t2">
                <span className="mt-[5px] size-1.5 shrink-0 rounded-full bg-warn" aria-hidden />
                <span className="min-w-0 break-words">
                  Logios isn't answering{feed.message ? `: ${feed.message}` : ""}
                </span>
              </span>
            </motion.p>
          )}
        </AnimatePresence>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${tab}-${project ?? "all"}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.12 } }}
            exit={{ opacity: 0, transition: { duration: 0.07 } }}
            className="px-2 pb-10 max-sm:pb-6"
          >
            {tab === "handled" ? (
              <HandledList groups={handled} live={live} />
            ) : (
              <>
                {clearable && (
                  <div className="flex h-9 items-center gap-2 pl-3 pr-1 text-xs text-t3" data-newsletters>
                    <span className="min-w-0 flex-1 truncate">
                      {newsletters.length === 1 ? "1 newsletter" : `${newsletters.length} newsletters`}
                    </span>
                    <Button variant="ghost" data-action="clear-newsletters" onClick={clearNewsletters}>
                      Clear newsletters
                    </Button>
                  </div>
                )}
                <Rows tab={tab} mails={visible} showProject={!project} project={project} />
                {capped > 0 && (
                  <p className="px-3 pt-4 text-xs text-t3" data-capped>
                    Showing the latest {inTab.length} of {inTab.length + capped}
                    {origin && (
                      <>
                        {" · "}
                        <a
                          href={origin}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-sm text-t2 transition-colors duration-150 hover:text-t1"
                        >
                          Open Logios
                        </a>
                      </>
                    )}
                  </p>
                )}
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

const rank = (p: string) => {
  const i = PROJECT_ORDER.indexOf(p);
  return i < 0 ? PROJECT_ORDER.length : i;
};

function FilterChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      data-project={label}
      onClick={onClick}
      className={cn(
        "relative h-6 shrink-0 rounded-md px-2 text-xs font-medium transition-colors duration-150",
        active ? "text-t1" : "text-t3 hover:text-t1",
      )}
    >
      {active && (
        <motion.span
          layoutId="project-chip"
          className="absolute inset-0 rounded-md bg-fill"
          transition={spring.snappy}
        />
      )}
      <span className="relative">{label}</span>
    </button>
  );
}

/* ---------------- Mail rows ---------------- */

type Exit = { kind: ExitKind; bulk: boolean };

const groupVariants: Variants = {
  open: { height: "auto", opacity: 1, transition: spring.smooth },
  closed: { height: 0, opacity: 0 },
  gone: { height: 0, opacity: 0, transition: { duration: 0.2, ease: easeOut, delay: 0.12 } },
};

function Rows({
  tab,
  mails,
  showProject,
  project,
}: {
  tab: MailTab;
  mails: Mail[];
  showProject: boolean;
  project: string | null;
}) {
  const selected = useStore((s) => s.selectedMailId);
  const live = useStore((s) => s.live);
  const exit = useMailUi(useShallow((s) => s.exit));
  // Opened from elsewhere (Home, the palette): bring the selected row into view.
  useEffect(() => {
    if (!selected) return;
    const row = document.querySelector<HTMLElement>(`[data-mail-id="${CSS.escape(selected)}"]`);
    row?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  // Rows present at mount stagger in; rows added later (undo) just open up.
  const firstIds = useRef<Set<string> | null>(null);
  if (firstIds.current === null) firstIds.current = new Set(mails.map((m) => m.id));
  const order = new Map(mails.map((m, i) => [m.id, i]));

  const groups = useMemo(() => {
    const out: { g: number; mails: Mail[] }[] = [];
    for (const m of mails) {
      const g = dayGroup(m.receivedAt);
      const last = out.at(-1);
      if (last && last.g === g) last.mails.push(m);
      else out.push({ g, mails: [m] });
    }
    return out;
  }, [mails]);

  return (
    <LayoutGroup id={`mail-${tab}`}>
      <AnimatePresence initial={false}>
        {groups.map(({ g, mails: rows }) => (
          <motion.section
            key={g}
            aria-label={DAY_LABELS[g]}
            variants={groupVariants}
            initial="closed"
            animate="open"
            exit="gone"
          >
            <h3 className="sticky top-0 z-10 flex h-8 items-end bg-bg px-3 pb-1.5 text-xs font-medium text-t3">
              {DAY_LABELS[g]}
            </h3>
            <AnimatePresence initial={false} custom={exit}>
              {rows.map((m) => {
                const i = order.get(m.id) ?? 0;
                return (
                  <Row
                    key={m.id}
                    mail={m}
                    dense={tab === "fyi"}
                    selected={m.id === selected}
                    showProject={showProject}
                    oneLine={tab === "fyi" || live}
                    enterDelay={firstIds.current!.has(m.id) ? 0.03 + Math.min(i, 14) * 0.026 : null}
                    index={i}
                  />
                );
              })}
            </AnimatePresence>
          </motion.section>
        ))}
      </AnimatePresence>
      {mails.length === 0 && (
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { delay: 0.3, duration: 0.3 } }}
          className={cn("px-3 pt-3 text-sm text-t3", !project && "sm:hidden")}
        >
          {project ? `No ${project} mail here.` : tab === "fyi" ? "Nothing else to read." : "Nothing needs you."}
        </motion.p>
      )}
    </LayoutGroup>
  );
}

const Row = memo(function Row({
  mail,
  dense,
  selected,
  showProject,
  oneLine,
  enterDelay,
  index,
}: {
  mail: Mail;
  dense: boolean;
  /** A one-line preview: FYI, and Logios's raw text previews. */
  oneLine: boolean;
  selected: boolean;
  showProject: boolean;
  enterDelay: number | null;
  index: number;
}) {
  const select = useStore((s) => s.selectMail);
  const variants: Variants = {
    open: { height: "auto", opacity: 1, x: 0, transition: spring.smooth },
    closed: { height: 0, opacity: 0 },
    gone: (e: Exit) => ({
      height: 0,
      opacity: 0,
      x: e.kind === "sent" ? 28 : -20,
      transition: {
        height: { ...spring.smooth, delay: e.bulk ? 0.06 + Math.min(index, 14) * 0.022 : 0.1 },
        opacity: { duration: 0.16, ease: easeOut, delay: e.bulk ? Math.min(index, 14) * 0.022 : 0 },
        x: { duration: 0.2, ease: easeOut, delay: e.bulk ? Math.min(index, 14) * 0.022 : 0 },
      },
    }),
  };
  const count = mail.count && mail.count > 1 ? mail.count : null;

  return (
    <motion.div variants={variants} initial="closed" animate="open" exit="gone" className="overflow-hidden">
      <motion.button
        type="button"
        data-mail-id={mail.id}
        aria-current={selected || undefined}
        onClick={() => select(mail.id)}
        initial={enterDelay === null ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: easeOut, delay: enterDelay ?? 0 }}
        className={cn(
          "group relative block w-full scroll-my-10 rounded-lg px-3 text-left outline-offset-[-2px] transition-colors duration-150",
          dense ? "py-2.5" : "py-3",
          !selected && "hover:bg-hover",
        )}
      >
        {selected && (
          <motion.span layoutId="sel" className="absolute inset-0 rounded-lg bg-sel" transition={spring.snappy} />
        )}
        <span className="relative flex items-baseline gap-2">
          <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
            <span className="truncate text-sm font-semibold text-t1">{mail.from}</span>
            {count && (
              <span className="shrink-0 text-xs tabular-nums text-t3" aria-label={`${count} messages`}>
                {count}
              </span>
            )}
          </span>
          {mail.tag && (
            <span
              className={cn(
                "shrink-0 text-xs font-medium tabular-nums",
                mail.tag.tone === "warn" ? "text-warn" : "text-t2",
              )}
            >
              {mail.tag.label}
            </span>
          )}
          {showProject && mail.project && (
            <span className="shrink-0 text-xs text-t3" data-row-project>
              {mail.project}
            </span>
          )}
          <span className="shrink-0 text-xs tabular-nums text-t3">{mailTime(mail.receivedAt)}</span>
        </span>
        <span className={cn("relative mt-0.5 block truncate text-sm", dense ? "text-t2" : "text-t1")}>
          {mail.subject || "(no subject)"}
        </span>
        {mail.summary && (
          <span
            className={cn("relative mt-1 break-words text-sm text-t3", oneLine ? "block truncate" : "line-clamp-2")}
          >
            {mail.summary}
          </span>
        )}
      </motion.button>
    </motion.div>
  );
});

/* ---------------- Handled ---------------- */

function HandledList({ groups, live }: { groups: HandledGroup[]; live: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  if (groups.length === 0) {
    return <p className="px-3 pt-3 text-sm text-t3">{live ? "No recent mail marked done or waiting." : "Nothing handled yet."}</p>;
  }
  return (
    <div>
      {groups.map((g, i) => (
        <motion.div
          key={g.id}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: easeOut, delay: 0.03 + i * 0.04 }}
        >
          <button
            type="button"
            data-handled-id={g.id}
            aria-expanded={open === g.id}
            onClick={() => setOpen(open === g.id ? null : g.id)}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left outline-offset-[-2px] transition-colors duration-150 hover:bg-hover"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-t1">{g.label}</span>
              <span className="mt-0.5 block truncate text-sm text-t3">{g.detail}</span>
            </span>
            <span className="text-sm tabular-nums text-t2">{g.count}</span>
            <motion.span animate={{ rotate: open === g.id ? 90 : 0 }} transition={spring.snappy} className="text-t4">
              <ChevronRight size={16} strokeWidth={1.5} />
            </motion.span>
          </button>
          <AnimatePresence initial={false}>
            {open === g.id && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1, transition: spring.smooth }}
                exit={{ height: 0, opacity: 0, transition: { duration: 0.18, ease: easeOut } }}
                className="overflow-hidden"
              >
                <ul className="pb-3 pl-3 pt-0.5">
                  {g.entries ? g.entries.map(m=><li key={m.id} className="flex items-center gap-3 py-2 pr-3">
                    <div className="min-w-0 flex-1"><div className="truncate">{m.subject}</div>
                    <div className="truncate text-xs text-t2">{m.from} · {m.project}</div></div>
                    <Button onClick={()=>useStore.getState().reopenMail(m.id)}>Reopen</Button></li>):g.senders.map((s, j) => (
                    <motion.li
                      key={`${s}-${j}`}
                      initial={{ opacity: 0, x: -4 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.24, ease: easeOut, delay: 0.04 + j * 0.03 }}
                      className="flex h-8 items-center gap-2.5 text-sm text-t2"
                    >
                      <Avatar name={s} square size={20} />
                      <span className="truncate">{s}</span>
                    </motion.li>
                  ))}
                </ul>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      ))}
    </div>
  );
}
