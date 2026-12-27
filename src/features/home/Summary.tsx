import { useMemo } from "react";
import { tokens, when } from "@/lib/format";
import { paceOf, tightestWindow } from "@/lib/limits";
import { liveThreads, needsQueue, unloadedNeeds, useStore } from "@/lib/store";
import { Ticker } from "@/ui";
import { StatusLine, type StatusItem } from "./StatusLine";

/**
 * The glance: what needs him, what is running, the tightest limit, tokens
 * today. One quiet row; each figure links to where it comes from.
 */
export function Summary() {
  const reports = useStore((s) => s.overview?.reports);
  const mails = useStore((s) => s.mails);
  const threads = useStore((s) => s.threads);
  const subscriptions = useStore((s) => s.subscriptions);
  const usage = useStore((s) => s.usage);
  const go = useStore((s) => s.go);

  const unloaded = useStore(unloadedNeeds);
  const needs = useMemo(() => needsQueue(mails, threads).length, [mails, threads]) + unloaded;
  const { top, sub } = useMemo(() => {
    const running = liveThreads(threads).filter((t) => t.status === "running");
    return { top: running.filter((t) => !t.parentId).length, sub: running.filter((t) => t.parentId).length };
  }, [threads]);
  // Only subscriptions with a usage feed have a real number to compare.
  const tight = useMemo(() => tightestWindow(subscriptions.filter((s) => s.connected !== false)), [subscriptions]);
  const pace = useMemo(() => (tight ? paceOf(tight.window) : undefined), [tight]);
  const today = usage.length ? [...usage].sort((a, b) => a.date - b.date)[usage.length - 1] : undefined;
  const todayTokens = today ? Object.values(today.tokens).reduce((a, b) => a + b, 0) : 0;

  const items: StatusItem[] = [];
  // At zero the queue card already says so in words.
  if (needs > 0)
    items.push({
      id: "needs",
      value: <Ticker value={needs} />,
      label: needs === 1 ? "needs you" : "need you",
      onClick: () => go("mail"),
    });
  if (reports)
    items.push({
      id: "running",
      value: <Ticker value={top} />,
      label: sub > 0 ? `running, ${sub} sub-agent${sub === 1 ? "" : "s"}` : "running",
      onClick: () => go("code"),
    });
  if (tight) {
    const used = Math.min(1, tight.window.used);
    items.push({
      id: "limit",
      value: <Ticker value={Math.round(used * 100)} format={(n) => `${Math.round(n)}%`} />,
      label: `${tight.sub.name} ${tight.window.label.toLowerCase()}`,
      tone: !pace?.ahead && used >= 0.9 && used < 1 ? "warn" : undefined,
      note:
        used >= 1 ? (
          <>
            <span className="text-t4">·</span>
            <span className="text-bad">limit reached</span>
          </>
        ) : pace?.ahead ? (
          <>
            <span className="text-t4">·</span>
            <span className="text-warn">ahead of pace</span>
          </>
        ) : undefined,
      tip: pace?.runsOutAt
        ? `Runs out ${when(pace.runsOutAt)}`
        : tight.window.resetsAt
          ? `Resets ${when(tight.window.resetsAt)}`
          : undefined,
      onClick: () => go("code"),
    });
  }
  if (reports)
    items.push({
      id: "tokens",
      value: <Ticker value={todayTokens} format={tokens} />,
      label: "tokens today",
      onClick: () => go("code"),
    });

  if (!items.length) return null;
  return <StatusLine items={items} />;
}
