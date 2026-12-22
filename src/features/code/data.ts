import { useMemo } from "react";
import { liveThreads, threadsBy, useStore } from "@/lib/store";
import type { Thread } from "@/lib/types";

const byUpdated = (a: Thread, b: Thread) => b.updatedAt - a.updatedAt;

export interface SubGroup {
  parent?: Thread;
  parentId: string;
  children: Thread[];
}

/** Everything the Code view groups and counts, derived once from the store. */
export function useCodeThreads() {
  const threads = useStore((s) => s.threads);
  return useMemo(() => {
    const live = liveThreads(threads);
    const waiting = threadsBy(threads, "waiting").sort(byUpdated);
    const running = threadsBy(threads, "running");
    const top = running.filter((t) => !t.parentId);
    const subs = running.filter((t) => t.parentId);
    const groups = new Map<string, SubGroup>();
    for (const t of subs) {
      const g = groups.get(t.parentId!) ?? {
        parentId: t.parentId!,
        parent: threads.find((p) => p.id === t.parentId),
        children: [],
      };
      g.children.push(t);
      groups.set(t.parentId!, g);
    }
    const finished = threadsBy(threads, "finished").sort(byUpdated);
    return { threads, live, waiting, top, subs, groups, finished };
  }, [threads]);
}
