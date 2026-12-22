import { Check } from "lucide-react";
import { motion } from "motion/react";
import { createContext, useContext } from "react";
import { cn } from "@/lib/cn";
import { ago } from "@/lib/format";
import { easeOut, spring } from "@/lib/motion";
import { useStore } from "@/lib/store";
import type { Thread } from "@/lib/types";
import { Spinner } from "@/ui";

/** Shared column template: status, title (flexible), project, model, time. */
export const COLS =
  "grid grid-cols-[16px_minmax(0,1fr)_136px_84px_64px] items-center gap-x-3 max-sm:grid-cols-[16px_minmax(0,1fr)_auto]";
/** Same, with a machine column after the model (live mode, threads on two machines). */
export const COLS_MACHINE =
  "grid grid-cols-[16px_minmax(0,1fr)_128px_84px_96px_64px] items-center gap-x-3 max-sm:grid-cols-[16px_minmax(0,1fr)_auto]";

/** True when the rows below should show which machine each thread runs on. */
export const MachineColumn = createContext(false);
export const useCols = () => (useContext(MachineColumn) ? COLS_MACHINE : COLS);

/** "Sam's MacBook Pro" -> "MacBook Pro"; unknown ids pass through. */
export function useMachineName(id?: string) {
  const name = useStore((s) => (id ? (s.machines.find((m) => m.id === id)?.name ?? id) : undefined));
  return name?.replace(/^\S+'s\s+/, "");
}

/** Edge-to-edge row padding inside a flush card. */
export const ROW_X = "px-5 max-sm:px-4";

export function StatusIcon({ thread, size = 12 }: { thread: Thread; size?: number }) {
  if (thread.status === "running") return <Spinner size={size} />;
  if (thread.status === "waiting")
    return <span role="img" aria-label="Waiting on you" className="size-2 rounded-full bg-warn" />;
  return <Check size={15} strokeWidth={1.75} aria-label="Finished" className="text-t3" />;
}

/**
 * Wrapper that lets a row arrive and leave: on exit it slides right and
 * fades, then the list closes the gap. `custom` staggers a batch exit.
 */
export function RowPresence({ index = 0, children }: { index?: number; children: React.ReactNode }) {
  return (
    <motion.div
      custom={index}
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto", x: 0, transition: { height: spring.smooth, opacity: { duration: 0.2 } } }}
      exit="leave"
      variants={{
        leave: (i: number) => ({
          opacity: 0,
          x: 24,
          height: 0,
          transition: {
            opacity: { duration: 0.16, ease: easeOut, delay: Math.min(i, 8) * 0.035 },
            x: { duration: 0.18, ease: easeOut, delay: Math.min(i, 8) * 0.035 },
            height: { ...spring.smooth, delay: 0.12 + Math.min(i, 8) * 0.035 },
          },
        }),
      }}
      className="overflow-hidden"
    >
      {children}
    </motion.div>
  );
}

export function ThreadRow({
  thread,
  depth = 0,
  onOpen,
  onSettle,
}: {
  thread: Thread;
  depth?: 0 | 1;
  onOpen: (id: string) => void;
  onSettle?: (id: string) => void;
}) {
  const sub = depth === 1;
  const cols = useCols();
  const machineCol = useContext(MachineColumn);
  const machine = useMachineName(thread.machine);
  return (
    <div
      role="button"
      tabIndex={0}
      data-thread-id={thread.id}
      onClick={() => onOpen(thread.id)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(thread.id);
        }
      }}
      className={cn(
        cols,
        ROW_X,
        "group cursor-pointer transition-colors duration-150 hover:bg-card-hover focus-visible:outline-offset-[-2px]",
        sub ? "h-9" : "h-10 max-sm:h-auto max-sm:min-h-11 max-sm:py-2",
      )}
    >
      <span className="grid place-items-center">
        {sub ? <span aria-hidden className="h-9 w-px bg-line" /> : <StatusIcon thread={thread} />}
      </span>

      <span className={cn("flex min-w-0 items-baseline gap-2.5 max-sm:flex-col max-sm:gap-0.5", sub && "pl-1")}>
        {sub && (
          <span className="self-center">
            <StatusIcon thread={thread} size={10} />
          </span>
        )}
        <span className={cn("truncate", sub ? "text-sm text-t2" : "text-base text-t1")}>{thread.title}</span>
        {thread.note && <span className="shrink-0 text-sm text-t3 max-sm:shrink">{thread.note}</span>}
      </span>

      <span className={cn("truncate text-sm max-sm:hidden", sub ? "text-t4" : "text-t3")}>{thread.project}</span>
      <span className={cn("truncate text-sm max-sm:hidden", sub ? "text-t4" : "text-t3")}>{thread.model}</span>
      {machineCol && (
        <span className={cn("truncate text-sm max-sm:hidden", sub ? "text-t4" : "text-t3")} data-thread-machine>
          {machine}
        </span>
      )}

      <span className="relative flex h-full items-center justify-end">
        <span
          className={cn(
            "text-sm tabular-nums text-t3 transition-opacity duration-150",
            onSettle && "group-hover:opacity-0 group-has-[:focus-visible]:opacity-0",
          )}
        >
          {ago(thread.updatedAt)}
        </span>
        {onSettle && (
          <button
            data-settle={thread.id}
            onClick={(e) => {
              e.stopPropagation();
              onSettle(thread.id);
            }}
            className="absolute right-[-6px] top-1/2 flex h-7 -translate-y-1/2 items-center rounded-md bg-fill px-2.5 text-xs font-medium text-t1 opacity-0 transition-[opacity,background-color] duration-150 hover:bg-fill-2 focus-visible:opacity-100 group-hover:opacity-100 max-sm:hidden"
          >
            Settle
          </button>
        )}
      </span>
    </div>
  );
}
