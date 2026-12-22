import { motion } from "motion/react";
import { useMemo } from "react";
import { dayLabel, tokens } from "@/lib/format";
import { spring } from "@/lib/motion";
import { providerById, providerOrder } from "@/lib/providers";
import { useStore } from "@/lib/store";
import { Card, CardHeader, ProviderIcon, Ticker, Tip } from "@/ui";
import { SourceNote, useSourceDown } from "./sources";

/** Tokens over the last two weeks as a small bar chart, today's total up front. */
export function Usage() {
  const usage = useStore((s) => s.usage);
  const subscriptions = useStore((s) => s.subscriptions);
  const go = useStore((s) => s.go);
  const down = useSourceDown("t3");

  const { days, max, today, providers } = useMemo(() => {
    const days = [...usage].sort((a, b) => a.date - b.date).slice(-14);
    const ids = [...new Set(days.flatMap((d) => Object.keys(d.tokens)))].sort((a, b) => providerOrder(a) - providerOrder(b));
    const providers = ids.map((id) => ({
      id,
      name: subscriptions.find((s) => s.provider === id)?.name ?? providerById(id)?.name ?? id,
      color: subscriptions.find((s) => s.provider === id)?.color ?? providerById(id)?.color ?? "rgb(255 255 255 / 0.6)",
    }));
    const total = (d: (typeof days)[number]) => Object.values(d.tokens).reduce((a, b) => a + b, 0);
    return { days, providers, max: Math.max(1, ...days.map(total)), today: days.length ? total(days[days.length - 1]) : 0 };
  }, [usage, subscriptions]);

  return (
    <Card role="region" aria-label="Tokens" data-card="usage">
      <CardHeader
        title="Tokens"
        action={down ? <SourceNote id="t3" /> : <span className="text-xs text-t3">14 days</span>}
        className="mb-3"
      />
      <button type="button" onClick={() => go("code")} className="group block w-full text-left" data-action="open-usage">
        <div className="flex items-baseline gap-2">
          <Ticker value={today} format={tokens} className="text-2xl font-medium tracking-tight text-t1" />
          <span className="text-sm text-t3">today</span>
        </div>
        <div className="mt-4 flex h-14 items-end gap-[3px]" role="img" aria-label="Tokens per day, last 14 days">
          {days.map((d, i) => {
            const total = Object.values(d.tokens).reduce((a, b) => a + b, 0);
            const last = i === days.length - 1;
            return (
              <Tip key={d.date} side="top" label={`${last ? "Today" : dayLabel(d.date)} · ${tokens(total)}`}>
                <span className="flex h-full min-w-0 flex-1 items-end">
                  <motion.span
                    className="flex w-full origin-bottom flex-col-reverse gap-px overflow-hidden rounded-t-[2px]"
                    style={{ height: `${Math.max(total > 0 ? 4 : 2, (total / max) * 100)}%`, opacity: last ? 1 : 0.85 }}
                    initial={{ scaleY: 0 }}
                    animate={{ scaleY: 1, transition: { ...spring.data, delay: 0.1 + i * 0.018 } }}
                  >
                    {total === 0 ? (
                      <span className="h-full w-full bg-fill" />
                    ) : (
                      providers.map((p) =>
                        d.tokens[p.id] ? (
                          <span key={p.id} style={{ background: p.color, flexGrow: d.tokens[p.id], flexBasis: 0 }} className="min-h-px w-full" />
                        ) : null,
                      )
                    )}
                  </motion.span>
                </span>
              </Tip>
            );
          })}
        </div>
      </button>
      {providers.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-t3">
          {providers.map((p) => (
            <span key={p.id} className="flex items-center gap-1.5">
              <ProviderIcon provider={p.id} color={p.color} className="size-3" />
              {p.name}
            </span>
          ))}
        </div>
      )}
    </Card>
  );
}
