import { AnimatePresence, motion } from "motion/react";
import { ChevronRight, Plus } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { spring } from "@/lib/motion";
import { PROVIDERS, makeWindows, subscriptionFromPreset, type ProviderPreset } from "@/lib/providers";
import { useStore } from "@/lib/store";
import type { Subscription } from "@/lib/types";
import { Button } from "@/ui";
import { PriceField, TextField, Toggles } from "./controls";
import { Swatch, reveal } from "./SubscriptionRow";
import { WINDOW_CHOICES, nextCustomColor, priceLabel, slug } from "./shared";

const uid = () => Math.random().toString(36).slice(2, 9);

/** "Add subscription": catalog providers, their plans, and a custom form. */
export function AddFlow({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: (sub: Subscription) => void;
}) {
  const subs = useStore((s) => s.subscriptions);
  const add = useStore((s) => s.addSubscription);
  const [picked, setPicked] = useState<string | null>(null);
  const id = useId();

  const owned = useMemo(() => new Set(subs.map((s) => s.provider)), [subs]);
  // Providers he doesn't have yet first, catalog order otherwise.
  const providers = useMemo(
    () => [...PROVIDERS.filter((p) => !owned.has(p.id)), ...PROVIDERS.filter((p) => owned.has(p.id))],
    // Order is fixed while the list is open so rows don't jump after an add.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open],
  );

  const commit = (sub: Subscription) => {
    add(sub);
    setPicked(null);
    onOpenChange(false);
    onAdded(sub);
  };

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          onOpenChange(!open);
          setPicked(null);
        }}
        aria-expanded={open}
        aria-controls={`${id}-catalog`}
        className="flex h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium text-t2 transition-colors duration-150 hover:bg-hover hover:text-t1"
        data-add-subscription
      >
        <motion.span animate={{ rotate: open ? 45 : 0 }} transition={spring.snappy} className="-ml-1 grid size-4 place-items-center">
          <Plus size={16} strokeWidth={1.5} />
        </motion.span>
        Add subscription
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="catalog" id={`${id}-catalog`} {...reveal} className="overflow-hidden">
            <div className="pb-1">
              {providers.map((p) => (
                <ProviderItem
                  key={p.id}
                  provider={p}
                  added={subs.filter((s) => s.provider === p.id).map((s) => s.plan)}
                  expanded={picked === p.id}
                  onToggle={() => setPicked(picked === p.id ? null : p.id)}
                  onPick={(planId) => commit(subscriptionFromPreset(p.id, planId))}
                />
              ))}
              <CustomItem
                expanded={picked === "custom"}
                onToggle={() => setPicked(picked === "custom" ? null : "custom")}
                onAdd={commit}
                subs={subs}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ItemButton({
  expanded,
  onToggle,
  children,
  ...rest
}: {
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
} & Record<`data-${string}`, string>) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="flex h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors duration-150 hover:bg-hover"
      {...rest}
    >
      {children}
      <motion.span
        aria-hidden
        animate={{ rotate: expanded ? 90 : 0 }}
        transition={spring.snappy}
        className="-mr-1 shrink-0 text-t4"
      >
        <ChevronRight size={16} strokeWidth={1.5} />
      </motion.span>
    </button>
  );
}

function ProviderItem({
  provider,
  added,
  expanded,
  onToggle,
  onPick,
}: {
  provider: ProviderPreset;
  added: string[];
  expanded: boolean;
  onToggle: () => void;
  onPick: (planId: string) => void;
}) {
  return (
    <div className={cn("rounded-lg transition-colors duration-150", expanded && "bg-white/[0.035]")}>
      <ItemButton expanded={expanded} onToggle={onToggle} data-provider={provider.id}>
        <Swatch color={provider.color} provider={provider.id} />
        <span className="font-medium text-t1">{provider.name}</span>
        <span className="truncate text-t3">{provider.by}</span>
        <span className="ml-auto shrink-0 pl-2 text-xs text-t3">{added.length > 0 && "Added"}</span>
      </ItemButton>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div key="plans" {...reveal} className="overflow-hidden">
            <ul className="px-1.5 pb-1.5">
              {provider.plans.map((plan) => {
                const have = added.includes(plan.name);
                return (
                  <li key={plan.id}>
                    <button
                      type="button"
                      onClick={() => onPick(plan.id)}
                      className="group flex h-9 w-full items-center gap-2 rounded-md pl-[26px] pr-2 text-left text-sm transition-colors duration-150 hover:bg-fill"
                      data-add-plan={`${provider.id}:${plan.id}`}
                    >
                      <span className="text-t1">{plan.name}</span>
                      <span className="truncate text-t3">{plan.windows.map((w) => w.label).join(", ")}</span>
                      <span className="ml-auto shrink-0 pl-2 tabular-nums text-t2">
                        {plan.price !== undefined ? priceLabel(plan.price) : ""}
                      </span>
                      <span className="w-[68px] shrink-0 text-right text-xs text-t3 transition-colors group-hover:text-t1 group-focus-visible:text-t1">
                        {have ? "Add another" : "Add"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function CustomItem({
  expanded,
  onToggle,
  onAdd,
  subs,
}: {
  expanded: boolean;
  onToggle: () => void;
  onAdd: (sub: Subscription) => void;
  subs: Subscription[];
}) {
  return (
    <div className={cn("rounded-lg transition-colors duration-150", expanded && "bg-white/[0.035]")}>
      <ItemButton expanded={expanded} onToggle={onToggle} data-provider="custom">
        <span aria-hidden className="size-2 shrink-0 rounded-[3px] shadow-[inset_0_0_0_1px_var(--color-t3)]" />
        <span className="font-medium text-t1">Custom</span>
        <span className="truncate text-t3">Anything else</span>
        <span className="ml-auto" />
      </ItemButton>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div key="form" {...reveal} className="overflow-hidden">
            <CustomForm subs={subs} onAdd={onAdd} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function CustomForm({ subs, onAdd }: { subs: Subscription[]; onAdd: (sub: Subscription) => void }) {
  const id = useId();
  const [name, setName] = useState("");
  const [plan, setPlan] = useState("");
  const [price, setPrice] = useState<number | undefined>(undefined);
  const [windows, setWindows] = useState<string[]>(["Monthly"]);
  const ready = name.trim().length > 0 && windows.length > 0;

  const submit = () => {
    if (!ready) return;
    const now = Date.now();
    const defs = WINDOW_CHOICES.filter((c) => windows.includes(c.label)).map((c) => ({ label: c.label, hours: c.hours }));
    onAdd({
      id: uid(),
      provider: `custom:${slug(name)}`,
      name: name.trim(),
      plan: plan.trim() || "Custom",
      color: nextCustomColor(subs),
      price,
      renewsAt: now + 30 * 24 * 3600e3,
      windows: makeWindows(defs, now),
    });
  };

  const label = "flex h-8 items-center text-sm text-t3";
  return (
    <form
      className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-2 gap-y-1 px-3 pb-3 pt-0.5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      data-custom-form
    >
      <label htmlFor={`${id}-name`} className={label}>
        Name
      </label>
      <TextField
        id={`${id}-name`}
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Mistral, Perplexity…"
        wrapClassName="-ml-2"
        data-custom-name
      />
      <label htmlFor={`${id}-plan`} className={label}>
        Plan
      </label>
      <TextField
        id={`${id}-plan`}
        value={plan}
        onChange={(e) => setPlan(e.target.value)}
        placeholder="Pro"
        wrapClassName="-ml-2"
      />
      <label htmlFor={`${id}-price`} className={label}>
        Price
      </label>
      <div className="-ml-2">
        <PriceField id={`${id}-price`} value={price} onChange={setPrice} placeholder="0" />
      </div>
      <span className={label}>Limits</span>
      <div className="flex min-h-8 items-center py-0.5">
        <Toggles
          label="Limits"
          items={WINDOW_CHOICES.map((c) => ({ value: c.label as string, label: c.short }))}
          value={windows}
          onChange={setWindows}
        />
      </div>
      <div className="col-span-2 flex justify-end pt-1">
        <Button type="submit" variant="solid" disabled={!ready} data-custom-submit>
          Add {name.trim() || "subscription"}
        </Button>
      </div>
    </form>
  );
}
