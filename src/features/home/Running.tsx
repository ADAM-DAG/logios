import { AnimatePresence, motion } from "motion/react";
import { useMemo } from "react";
import { collapse } from "@/lib/motion";
import { liveThreads, useStore } from "@/lib/store";
import { Card, CardHeader, Spinner } from "@/ui";
import { SourceNote, useSourceDown } from "./sources";
import { duration, useNow } from "./useNow";

const rowClass =
  "flex w-full items-center gap-3 px-5 text-left transition-colors duration-150 hover:bg-card-hover focus-visible:outline-offset-[-2px] max-sm:px-4";

/** Top-level threads that are working right now; sub-agents fold into one line. */
export function Running() {
  const threads = useStore((s) => s.threads);
  const go = useStore((s) => s.go);
  const down = useSourceDown("t3");
  const now = useNow();
  const { top, sub } = useMemo(() => {
    const running = liveThreads(threads).filter((t) => t.status === "running");
    return { top: running.filter((t) => !t.parentId), sub: running.filter((t) => t.parentId).length };
  }, [threads]);

  return (
    <Card flush role="region" aria-label="Running" className="overflow-hidden" data-card="running">
      <CardHeader
        title="Running"
        count={top.length || undefined}
        action={down ? <SourceNote id="t3" /> : undefined}
        className="box-content px-5 pb-1.5 pt-5 max-sm:px-4"
      />
      {top.length === 0 && sub === 0 ? (
        <p className="flex h-11 items-center px-5 pb-2 text-sm text-t3 max-sm:px-4">Nothing running.</p>
      ) : (
        <ul className="pb-2">
          <AnimatePresence initial={false}>
            {top.map((t) => (
              <motion.li key={t.id} variants={collapse} initial="hidden" animate="show" exit="exit" className="overflow-hidden">
                <button type="button" data-thread-id={t.id} onClick={() => go("code")} className={`${rowClass} h-10`}>
                  {/* Same 30px column as the queue's avatars, so titles share one edge. */}
                  <span className="grid w-[30px] shrink-0 place-items-center">
                    <Spinner size={12} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-base text-t1">{t.title}</span>
                  <span className="max-w-[30%] shrink-0 truncate text-sm text-t3 max-sm:hidden">{t.project}</span>
                  <span className="w-14 shrink-0 text-right text-sm tabular-nums text-t3" title="Running for">
                    {duration(now - t.startedAt)}
                  </span>
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
          {sub > 0 && (
            <li>
              <button type="button" data-subagents onClick={() => go("code")} className={`${rowClass} h-9 text-sm text-t3 hover:text-t2`}>
                <span className="w-[30px] shrink-0" />
                {sub} sub-agent{sub === 1 ? "" : "s"} running
              </button>
            </li>
          )}
        </ul>
      )}
    </Card>
  );
}
