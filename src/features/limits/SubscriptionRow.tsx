import { AnimatePresence, motion } from "motion/react";
import { ChevronRight } from "lucide-react";
import { useId } from "react";
import { cn } from "@/lib/cn";
import { easeOut, spring } from "@/lib/motion";
import { makeWindows, providerById } from "@/lib/providers";
import { useStore } from "@/lib/store";
import type { Subscription } from "@/lib/types";
import { Button, ProviderIcon, hasProviderMark } from "@/ui";
import { Choice, DateField, PriceField, TextField, Toggle, Toggles } from "./controls";
import {
  WINDOW_CHOICES,
  currentPlan,
  fromDateInput,
  isCustom,
  priceLabel,
  toDateInput,
  windowsForPlan,
} from "./shared";

export const reveal = {
  initial: { height: 0, opacity: 0 },
  animate: { height: "auto", opacity: 1, transition: { height: spring.smooth, opacity: { duration: 0.2, delay: 0.04 } } },
  exit: { height: 0, opacity: 0, transition: { height: { duration: 0.2, ease: easeOut }, opacity: { duration: 0.12 } } },
} as const;

function inDays(ms: number) {
  const start = new Date();
  start.setHours(12, 0, 0, 0);
  const d = Math.round((ms - start.getTime()) / 864e5);
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  if (d < 0) return d === -1 ? "yesterday" : `${-d} days ago`;
  return `in ${d} days`;
}

export function Swatch({ color, dim, provider }: { color: string; dim?: boolean; provider?: string }) {
  if (hasProviderMark(provider)) return <ProviderIcon provider={provider} color={color} dim={dim} />;
  return (
    <span
      aria-hidden
      className={cn("size-2 shrink-0 rounded-[3px] transition-opacity", dim && "opacity-40")}
      style={{ background: color }}
    />
  );
}

export function SubscriptionRow({
  sub,
  expanded,
  onToggle,
}: {
  sub: Subscription;
  expanded: boolean;
  onToggle: () => void;
}) {
  const id = useId();
  return (
    <div
      className={cn("rounded-lg transition-colors duration-150", expanded && "bg-white/[0.035]")}
      data-sub-row={sub.id}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={`${id}-details`}
        className={cn(
          "flex h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors duration-150",
          !expanded && "hover:bg-hover",
        )}
      >
        <Swatch color={sub.color} dim={sub.paused} provider={sub.provider} />
        <span className={cn("truncate font-medium", sub.paused ? "text-t3" : "text-t1")}>{sub.name}</span>
        <span className="truncate text-t3">{sub.plan}</span>
        <span className="ml-auto shrink-0 pl-2 tabular-nums">
          {sub.paused ? (
            <span className="text-t3">Paused</span>
          ) : sub.price !== undefined ? (
            <span className="text-t2">{priceLabel(sub.price)}</span>
          ) : null}
        </span>
        <motion.span
          aria-hidden
          animate={{ rotate: expanded ? 90 : 0 }}
          transition={spring.snappy}
          className="-mr-1 shrink-0 text-t4"
        >
          <ChevronRight size={16} strokeWidth={1.5} />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div key="details" id={`${id}-details`} {...reveal} className="overflow-hidden">
            <Details sub={sub} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Label({ htmlFor, children }: { htmlFor?: string; children: React.ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="flex h-8 items-center text-sm text-t3">
      {children}
    </label>
  );
}

function Details({ sub }: { sub: Subscription }) {
  const id = useId();
  const update = useStore((s) => s.updateSubscription);
  const remove = useStore((s) => s.removeSubscription);
  const provider = providerById(sub.provider);
  const custom = isCustom(sub) || !provider;
  const plan = currentPlan(sub);

  const windowLabels = sub.windows.map((w) => w.label);
  const customWindowValues: string[] = WINDOW_CHOICES.filter((c) => windowLabels.includes(c.label)).map((c) => c.label);

  return (
    <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-2 gap-y-1 px-3 pb-3 pt-0.5">
      <Label htmlFor={custom ? `${id}-plan` : undefined}>Plan</Label>
      <div className="flex min-h-8 items-center">
        {custom ? (
          <TextField
            id={`${id}-plan`}
            value={sub.plan}
            onChange={(e) => update(sub.id, { plan: e.target.value })}
            placeholder="Plan name"
            wrapClassName="-ml-2 w-full"
          />
        ) : (
          <div className="-ml-2">
            <Choice
              label="Plan"
              items={provider.plans.map((p) => ({ value: p.id, label: p.name }))}
              value={plan?.id}
              onChange={(planId) => {
                const next = provider.plans.find((p) => p.id === planId);
                if (!next || next.id === plan?.id) return;
                update(sub.id, {
                  plan: next.name,
                  price: next.price,
                  windows: windowsForPlan(sub.windows, next.windows),
                });
              }}
            />
          </div>
        )}
      </div>

      {custom && (
        <>
          <Label>Limits</Label>
          <div className="flex min-h-8 items-center py-0.5">
            <Toggles
              label="Limits"
              items={WINDOW_CHOICES.map((c) => ({ value: c.label as string, label: c.short }))}
              value={customWindowValues}
              onChange={(labels) => {
                const kept = sub.windows.filter((w) => labels.includes(w.label));
                const added = WINDOW_CHOICES.filter(
                  (c) => labels.includes(c.label) && !kept.some((w) => w.label === c.label),
                );
                const all = [...kept, ...makeWindows(added.map((c) => ({ label: c.label, hours: c.hours })))];
                all.sort((a, b) => a.hours - b.hours);
                update(sub.id, { windows: all });
              }}
            />
          </div>
        </>
      )}

      <Label htmlFor={`${id}-price`}>Price</Label>
      <div className="-ml-2">
        <PriceField id={`${id}-price`} value={sub.price} onChange={(price) => update(sub.id, { price })} />
      </div>

      <Label htmlFor={`${id}-renews`}>Renews</Label>
      <div className="-ml-2 flex items-center gap-2">
        <DateField
          id={`${id}-renews`}
          value={toDateInput(sub.renewsAt)}
          onChange={(v) => update(sub.id, { renewsAt: fromDateInput(v) })}
        />
        {sub.renewsAt && <span className="truncate text-sm text-t3">{inDays(sub.renewsAt)}</span>}
      </div>

      <Label htmlFor={`${id}-pause`}>Pause</Label>
      <div className="flex h-8 items-center gap-3">
        <Toggle id={`${id}-pause`} checked={!!sub.paused} onCheckedChange={(paused) => update(sub.id, { paused })} />
        <Button
          variant="ghost"
          onClick={() => remove(sub.id)}
          className="-mr-1.5 ml-auto hover:text-bad"
          data-remove-subscription
        >
          Remove
        </Button>
      </div>
    </div>
  );
}
