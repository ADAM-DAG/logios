import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle } from "lucide-react";
import { useMemo } from "react";
import { cn } from "@/lib/cn";
import { ago, percent, when } from "@/lib/format";
import { paceOf } from "@/lib/limits";
import { collapse } from "@/lib/motion";
import { useStore } from "@/lib/store";
import type { LimitWindow, Subscription } from "@/lib/types";
import { Button, Card, CardHeader, Meter, ProviderIcon, Tip } from "@/ui";
import { sheetOrigin, spanName, toneOf, useNow } from "./shared";

/** Read-only usage card: "am I about to run out?" at a glance. */
export function Limits({ className }: { className?: string }) {
  const subs = useStore((s) => s.subscriptions);
  const setOpen = useStore((s) => s.setSubscriptionsOpen);
  const active = useMemo(() => subs.filter((s) => !s.paused), [subs]);
  const now = useNow();
  const openSheet = (e: React.MouseEvent<HTMLElement>) => {
    sheetOrigin.el = e.currentTarget;
    setOpen(true);
  };

  return (
    <Card role="region" aria-label="Limits" className={className} data-limits>
      <CardHeader
        title="Limits"
        action={
          subs.length > 0 && (
            <Button variant="ghost" onClick={openSheet} data-limits-manage className="-mr-2.5">
              Manage
            </Button>
          )
        }
        className="mb-4"
      />
      {subs.length === 0 ? (
        <div className="flex h-8 items-center gap-3 text-sm text-t3">
          No subscriptions yet
          <Button onClick={openSheet} data-limits-add>
            Add
          </Button>
        </div>
      ) : active.length === 0 ? (
        <p className="flex h-8 items-center text-sm text-t3">All subscriptions are paused</p>
      ) : (
        <div className="-mb-4">
          <AnimatePresence initial={false}>
            {active.map((sub) => (
              <motion.div
                key={sub.id}
                variants={collapse}
                initial="hidden"
                animate="show"
                exit="exit"
                className="overflow-hidden"
                data-limit-sub={sub.id}
              >
                <SubscriptionLimits sub={sub} now={now} />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </Card>
  );
}

function SubscriptionLimits({ sub, now }: { sub: Subscription; now: number }) {
  // No usage feed: the plan is known, the numbers are not. Never invent them.
  const noData = sub.connected === false;
  const single = !noData && sub.windows.length === 1 ? sub.windows[0] : undefined;
  // Numbers older than a quarter of an hour say how old they are.
  const stale = !noData && !!sub.checkedAt && now - sub.checkedAt > 15 * 60e3;
  return (
    <div className="pb-4">
      <div className="flex h-5 items-center gap-2 text-sm">
        <ProviderIcon provider={sub.provider} color={sub.color} />
        <span className="shrink-0 font-medium text-t1">{sub.name}</span>
        <span className="truncate text-t3">{sub.plan}</span>
        {stale && (
          <Tip label={`Last checked with ${sub.name} ${ago(sub.checkedAt!, now)} ago`} side="top">
            <span className="ml-auto shrink-0 pl-2 text-2xs text-t3 tabular-nums" data-limit-stale>
              {ago(sub.checkedAt!, now)} ago
            </span>
          </Tip>
        )}
        {single && <Percent used={single.used} className={stale ? "pl-2" : "ml-auto pl-2"} />}
        {noData && (
          <span className="ml-auto shrink-0 pl-2 text-xs text-t3" data-limit-nodata>
            No usage data yet
          </span>
        )}
      </div>
      {noData ? null : sub.windows.length === 0 ? (
        <p className="mt-1 pl-4 text-2xs text-t3">No limits tracked</p>
      ) : (
        <div className="mt-2 flex flex-col gap-3 pl-4">
          {sub.windows.map((w) => (
            <WindowRow key={w.id} w={w} now={now} single={!!single} resets={sub.resets} />
          ))}
        </div>
      )}
    </div>
  );
}

function Percent({ used, className }: { used: number; className?: string }) {
  const tone = toneOf(used);
  return (
    <span
      className={cn(
        "shrink-0 text-xs tabular-nums",
        tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : "text-t1",
        className,
      )}
    >
      {percent(Math.min(1, used))}
    </span>
  );
}

function WindowRow({ w, now, single, resets }: { w: LimitWindow; now: number; single: boolean; resets?: number }) {
  const pace = paceOf(w, now);
  const tone = toneOf(w.used);
  const idle = !w.resetsAt;
  const spare = resets ? `${resets} reset${resets === 1 ? "" : "s"} left` : undefined;
  const detail = [
    `${percent(Math.min(1, w.used))} used`,
    idle ? "starts with your next message" : `${percent(pace.elapsed)} of ${spanName(w.hours)} gone`,
    pace.runsOutAt ? `runs out ${when(pace.runsOutAt, now)}` : undefined,
    idle ? undefined : `resets ${when(w.resetsAt, now)}`,
    w.used >= 1 ? spare : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  let foot: React.ReactNode;
  if (w.used >= 1) {
    foot = (
      <span className="flex items-center gap-1 text-bad">
        <AlertTriangle size={11} strokeWidth={1.75} aria-hidden />
        Limit reached · resets {when(w.resetsAt, now)}
        {spare && <span className="text-t3">· {spare}</span>}
      </span>
    );
  } else if (idle) {
    foot = <span>Not started</span>;
  } else if (pace.ahead && pace.runsOutAt) {
    foot = (
      <span className="flex items-center gap-1 text-warn">
        <AlertTriangle size={11} strokeWidth={1.75} aria-hidden />
        Ahead of pace · runs out {when(pace.runsOutAt, now)}
      </span>
    );
  } else {
    foot = <span>Resets {when(w.resetsAt, now)}</span>;
  }

  return (
    <Tip label={detail} side="top">
      <div
        tabIndex={0}
        aria-label={`${w.label}: ${detail}`}
        className="rounded-sm outline-offset-4"
        data-limit-window={w.id}
      >
        {!single && (
          <div className="mb-1.5 flex h-4 items-center justify-between text-xs">
            <span className="truncate text-t2">{w.label}</span>
            <Percent used={w.used} className="pl-2" />
          </div>
        )}
        <Meter value={w.used} pace={idle ? undefined : pace.elapsed} tone={tone} />
        <div className="mt-1.5 flex h-4 items-center gap-1 truncate text-2xs text-t3">
          {single && <span className="text-t3">{w.label} ·</span>}
          {foot}
        </div>
      </div>
    </Tip>
  );
}
