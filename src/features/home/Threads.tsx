import { AnimatePresence, motion } from "motion/react";
import { useMemo } from "react";
import { collapse } from "@/lib/motion";
import { liveThreads, useStore } from "@/lib/store";
import type { Thread } from "@/lib/types";
import { Button, Card, CardHeader, Spinner } from "@/ui";
import { SourceNote, useSourceDown } from "./sources";
import { duration, useNow } from "./useNow";

/** "Sam's MacBook Pro" reads better as "MacBook Pro" in a narrow column. */
const shortName = (name: string) => name.replace(/^\S+[’']s\s+/, "");

/**
 * Coding agents at a glance: anything waiting on him first, then what is
 * working right now. Sub-agents fold into one line.
 */
export function Threads() {
  const threads = useStore((s) => s.threads);
  const machines = useStore((s) => s.machines);
  const go = useStore((s) => s.go);
  const down = useSourceDown("t3");
  const now = useNow();
  const { rows, sub, finished } = useMemo(() => {
    const open = liveThreads(threads);
    const waiting = open.filter((t) => t.status === "waiting");
    const running = open.filter((t) => t.status === "running");
    return {
      rows: [...waiting, ...running.filter((t) => !t.parentId)],
      sub: running.filter((t) => t.parentId).length,
      finished: open.filter((t) => t.status === "finished" && !t.parentId).length,
    };
  }, [threads]);
  const where = (t: Thread) => {
    const machine = t.machine && machines.find((m) => m.id === t.machine);
    return [t.project, machine ? shortName(machine.name) : undefined].filter(Boolean).join(" · ");
  };

  return (
    <Card flush role="region" aria-label="Threads" className="overflow-hidden" data-card="threads">
      <CardHeader
        title="Threads"
        count={rows.length || undefined}
        action={
          down ? (
            <SourceNote id="t3" />
          ) : (
            <Button variant="ghost" onClick={() => go("code")} className="-mr-2.5" data-action="open-code">
              {finished > 0 ? `${finished} finished` : "Open"}
            </Button>
          )
        }
        className="box-content px-5 pb-1.5 pt-5 max-sm:px-4"
      />
      {rows.length === 0 && sub === 0 ? (
        <p className="flex h-11 items-center px-5 pb-2 text-sm text-t3 max-sm:px-4">Nothing running.</p>
      ) : (
        <ul className="pb-2">
          <AnimatePresence initial={false}>
            {rows.map((t) => {
              const waiting = t.status === "waiting";
              const row = (
                <>
                  <span className="grid w-[30px] shrink-0 place-items-center">
                    {waiting ? <span className="size-2 rounded-full bg-warn" aria-label="Waiting on you" /> : <Spinner size={12} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base text-t1">{t.title}</span>
                    <span className="block truncate text-xs text-t3">{waiting && t.note ? `${t.note} · ${where(t)}` : where(t)}</span>
                  </span>
                  <span className="w-16 shrink-0 text-right text-sm tabular-nums text-t3">
                    {duration(now - (waiting ? t.updatedAt : t.startedAt))}
                  </span>
                </>
              );
              const cls =
                "flex h-[52px] w-full items-center gap-3.5 px-5 text-left transition-colors duration-150 hover:bg-card-hover focus-visible:outline-offset-[-2px] max-sm:px-4";
              return (
                <motion.li key={t.id} variants={collapse} initial="hidden" animate="show" exit="exit" className="overflow-hidden">
                  {t.url ? (
                    <a href={t.url} target="_blank" rel="noreferrer" data-thread-id={t.id} className={cls}>
                      {row}
                    </a>
                  ) : (
                    <button type="button" data-thread-id={t.id} onClick={() => go("code")} className={cls}>
                      {row}
                    </button>
                  )}
                </motion.li>
              );
            })}
          </AnimatePresence>
          {sub > 0 && (
            <li>
              <button
                type="button"
                data-subagents
                onClick={() => go("code")}
                className="flex h-9 w-full items-center gap-3.5 px-5 text-left text-sm text-t3 transition-colors duration-150 hover:bg-card-hover hover:text-t2 max-sm:px-4"
              >
                <span className="w-[30px] shrink-0" />
                {sub} sub-agent{sub === 1 ? "" : "s"} working
              </button>
            </li>
          )}
        </ul>
      )}
    </Card>
  );
}
