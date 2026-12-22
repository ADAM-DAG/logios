import { ChevronRight } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useContext, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { ago } from "@/lib/format";
import { fade, spring } from "@/lib/motion";
import { useStore } from "@/lib/store";
import { Button, Card } from "@/ui";
import { useSourceDown } from "@/features/home/sources";
import { useCodeThreads, type SubGroup } from "./data";
import { MachineColumn, ROW_X, RowPresence, ThreadRow, useCols } from "./ThreadRow";

const VISIBLE = 5;

function Group({
  id,
  title,
  count,
  action,
  children,
}: {
  id: string;
  title: string;
  count: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card flush id={id} role="region" aria-label={title} className="scroll-mt-6 overflow-hidden">
      <header className={cn("flex h-6 box-content items-center gap-2 pb-1.5 pt-5", ROW_X)}>
        <h2 className="text-base font-medium">{title}</h2>
        <span className="text-sm tabular-nums text-t3">{count}</span>
        <div className="-my-1 ml-auto flex items-center">
          <AnimatePresence initial={false}>{action}</AnimatePresence>
        </div>
      </header>
      <div className="pb-2">{children}</div>
    </Card>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <motion.p
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { ...fade, delay: 0.18 } }}
      className={cn("flex h-10 items-center text-sm text-t3", ROW_X)}
    >
      {children}
    </motion.p>
  );
}

/** Waiting, running and finished threads, each as rows in shared columns. */
export function ThreadGroups({ onOpen }: { onOpen: (id: string) => void }) {
  const { threads, waiting, top, groups, subs, finished } = useCodeThreads();
  const settleThreads = useStore((s) => s.settleThreads);
  // T3 Code can't settle remotely yet, so live mode has no Settle controls.
  const live = useStore((s) => s.live);
  const down = useSourceDown("t3");
  const quiet = down ? "T3 Code isn't reporting." : undefined;
  const withMachine = useMemo(() => threads.some((t) => t.machine), [threads]);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? finished : finished.slice(0, VISIBLE);
  const hidden = finished.length - shown.length;

  // Sub-agents sit under their parent when it is running; otherwise in their own block after.
  const topIds = new Set(top.map((t) => t.id));
  const orphanGroups = [...groups.values()].filter((g) => !topIds.has(g.parentId));

  return (
    <MachineColumn.Provider value={withMachine}>
    <div id="code-threads" className="flex scroll-mt-6 flex-col gap-4">
      <Group id="code-waiting" title="Waiting on you" count={waiting.length}>
        <AnimatePresence initial={false}>
          {waiting.map((t) => (
            <RowPresence key={t.id}>
              <ThreadRow thread={t} onOpen={onOpen} />
            </RowPresence>
          ))}
        </AnimatePresence>
        {waiting.length === 0 && <Empty>{quiet ?? "Nothing needs you."}</Empty>}
      </Group>

      <Group
        id="code-running"
        title="Running"
        count={
          <>
            {top.length}
            {subs.length > 0 && <span className="text-t4"> + {subs.length} sub-agents</span>}
          </>
        }
      >
        <AnimatePresence initial={false}>
          {top.map((t) => (
            <RowPresence key={t.id}>
              <ThreadRow thread={t} onOpen={onOpen} />
              {groups.get(t.id) && <SubAgents group={groups.get(t.id)!} onOpen={onOpen} nested />}
            </RowPresence>
          ))}
          {orphanGroups.map((g) => (
            <RowPresence key={`g-${g.parentId}`}>
              <SubAgents group={g} onOpen={onOpen} />
            </RowPresence>
          ))}
        </AnimatePresence>
        {top.length === 0 && orphanGroups.length === 0 && <Empty>{quiet ?? "Nothing running."}</Empty>}
      </Group>

      <Group
        id="code-finished"
        title="Finished, not settled"
        count={finished.length}
        action={
          !live &&
          finished.length > 0 && (
            <motion.div key="settle-all" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade}>
              <Button data-settle-all onClick={() => settleThreads(finished.map((t) => t.id))}>
                Settle all
              </Button>
            </motion.div>
          )
        }
      >
        <AnimatePresence initial={false}>
          {shown.map((t, i) => (
            <RowPresence key={t.id} index={i}>
              <ThreadRow thread={t} onOpen={onOpen} onSettle={live ? undefined : (id) => settleThreads([id])} />
            </RowPresence>
          ))}
        </AnimatePresence>
        {finished.length === 0 && <Empty>{quiet ?? "All settled."}</Empty>}
        {(hidden > 0 || (showAll && finished.length > VISIBLE)) && (
          <button
            data-show-more
            onClick={() => setShowAll((v) => !v)}
            className={cn(
              "flex h-9 w-full items-center text-left text-sm text-t3 transition-colors duration-150 hover:bg-card-hover hover:text-t1",
              ROW_X,
            )}
          >
            {hidden > 0 ? `Show ${hidden} more` : "Show fewer"}
          </button>
        )}
      </Group>
    </div>
    </MachineColumn.Provider>
  );
}

/** Sub-agents behind a "4 sub-agents" toggle, indented and quieter than their parent. */
function SubAgents({ group, onOpen, nested }: { group: SubGroup; onOpen: (id: string) => void; nested?: boolean }) {
  const [open, setOpen] = useState(false);
  const cols = useCols();
  const withMachine = useContext(MachineColumn);
  const n = group.children.length;
  const latest = Math.max(...group.children.map((c) => c.updatedAt));
  return (
    <div>
      <button
        aria-expanded={open}
        data-subagents={group.parentId}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          cols,
          ROW_X,
          "group h-9 w-full text-left transition-colors duration-150 hover:bg-card-hover",
        )}
      >
        <span className="grid place-items-center text-t3">
          {nested ? (
            <span aria-hidden className="h-9 w-px bg-line" />
          ) : (
            <motion.span animate={{ rotate: open ? 90 : 0 }} transition={spring.snappy} className="grid">
              <ChevronRight size={14} strokeWidth={1.75} />
            </motion.span>
          )}
        </span>
        <span className={cn("flex min-w-0 items-center gap-2.5", nested && "pl-1")}>
          {nested && (
            <motion.span animate={{ rotate: open ? 90 : 0 }} transition={spring.snappy} className="grid text-t3">
              <ChevronRight size={14} strokeWidth={1.75} />
            </motion.span>
          )}
          <span className="shrink-0 text-sm text-t2 group-hover:text-t1">
            {n} {n === 1 ? "sub-agent" : "sub-agents"}
          </span>
          {!nested && group.parent && <span className="truncate text-sm text-t4">for {group.parent.title}</span>}
        </span>
        <span className="truncate text-sm text-t4 max-sm:hidden">{group.parent?.project ?? group.children[0].project}</span>
        <span className="max-sm:hidden" />
        {withMachine && <span className="max-sm:hidden" />}
        <span className="text-right text-sm tabular-nums text-t3">{ago(latest)}</span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="children"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0, transition: { duration: 0.18 } }}
            transition={spring.smooth}
            className="overflow-hidden"
          >
            {group.children.map((c) => (
              <ThreadRow key={c.id} thread={c} depth={1} onOpen={onOpen} />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
