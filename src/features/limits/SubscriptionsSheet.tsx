import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { collapse } from "@/lib/motion";
import { useStore } from "@/lib/store";
import { Sheet, Ticker } from "@/ui";
import { AddFlow } from "./AddFlow";
import { SubscriptionRow } from "./SubscriptionRow";
import { priceLabel, sheetOrigin } from "./shared";

/** Manage plans: switch, reprice, pause, remove, add. Changes apply immediately. */
export default function SubscriptionsSheet() {
  const open = useStore((s) => s.subscriptionsOpen);
  const setOpen = useStore((s) => s.setSubscriptionsOpen);

  // Return focus to whatever opened the sheet (Manage / Add) once it has gone.
  useEffect(() => {
    if (open) return;
    // Poll until the exit animation has unmounted the dialog and focus fell to <body>.
    const started = Date.now();
    const t = window.setInterval(() => {
      const el = sheetOrigin.el;
      const active = document.activeElement;
      if (!active || active === document.body) {
        if (el?.isConnected) el.focus({ preventScroll: true });
        window.clearInterval(t);
      } else if (Date.now() - started > 2000) window.clearInterval(t);
    }, 50);
    return () => window.clearInterval(t);
  }, [open]);

  return (
    <>
      <Sheet open={open} onOpenChange={setOpen} title="Subscriptions" footer={<Total />}>
        <Body />
      </Sheet>
    </>
  );
}

function Body() {
  const subs = useStore((s) => s.subscriptions);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [adding, setAdding] = useState(subs.length === 0);
  const ref = useRef<HTMLDivElement>(null);

  // Sheet autofocuses its Close button, which opens that button's tooltip and
  // makes the first Escape close the tooltip instead of the sheet. Start focus
  // on the first row instead.
  useEffect(() => {
    const t = window.setTimeout(() => ref.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true }), 30);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div ref={ref} className="p-2">
      <AnimatePresence initial={false}>
        {subs.length === 0 && (
          <motion.p
            key="empty"
            variants={collapse}
            initial="hidden"
            animate="show"
            exit="exit"
            className="overflow-hidden"
          >
            <span className="flex h-11 items-center px-3 text-sm text-t3">No subscriptions yet</span>
          </motion.p>
        )}
        {subs.map((sub) => (
          <motion.div
            key={sub.id}
            variants={collapse}
            initial="hidden"
            animate="show"
            exit="exit"
            className="overflow-hidden"
          >
            <SubscriptionRow
              sub={sub}
              expanded={expanded === sub.id}
              onToggle={() => setExpanded(expanded === sub.id ? null : sub.id)}
            />
          </motion.div>
        ))}
      </AnimatePresence>
      <div className="mx-3 my-2 h-px bg-line" />
      <AddFlow
        open={adding}
        onOpenChange={(v) => {
          setAdding(v);
          if (v) setExpanded(null);
        }}
        onAdded={() => setExpanded(null)}
      />
    </div>
  );
}

function Total() {
  const subs = useStore((s) => s.subscriptions);
  const { total, active, cents } = useMemo(() => {
    const live = subs.filter((s) => !s.paused);
    const total = live.reduce((sum, s) => sum + (s.price ?? 0), 0);
    return { total, active: live.length, cents: !Number.isInteger(Math.round(total * 100) / 100) };
  }, [subs]);
  return (
    <div className="flex h-8 items-center px-2 text-sm" data-subs-total>
      <Ticker
        value={total}
        format={(n) => (cents ? priceLabel(Math.round(n * 100) / 100) : priceLabel(Math.round(n)))}
        className="font-medium text-t1"
      />
      <span className="whitespace-pre text-t3">
        {" a month · "}
        <span className="tabular-nums">{active}</span> active
      </span>
    </div>
  );
}
