import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { easeOut } from "@/lib/motion";
import type { Mail } from "@/lib/types";
import { Button, Card, Kbd, Mark } from "@/ui";
import { askHermes, briefStartedAt } from "./mailUi";

const swap = {
  initial: { opacity: 0, y: 4 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.22, ease: easeOut } },
  exit: { opacity: 0, transition: { duration: 0.1 } },
};

/** Hermes's key points, in a card. Sample mail always has them. */
export function BriefPoints({ points }: { points: string[] }) {
  return (
    <Card aria-label="Hermes brief" className="flex gap-3.5 max-sm:p-4" data-brief="ready">
      <Mark size={16} className="mt-1 shrink-0" />
      <ul className="flex min-w-0 flex-col gap-2">
        {points.map((point, i) => (
          <motion.li
            key={i}
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.26, ease: easeOut, delay: 0.06 + i * 0.04 }}
            className={cn("break-words text-lg tabular-nums", i === 0 ? "text-t1" : "text-t2")}
          >
            {point}
          </motion.li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * Live mail: Hermes hasn't read it until asked (it spends his AI
 * subscription), then reads for 10 to 60 seconds while the rest of the
 * reader stays usable.
 */
export function LiveBrief({ mail }: { mail: Mail }) {
  const state = mail.briefState ?? "idle";
  const points = mail.brief.length ? mail.brief : mail.summary ? [mail.summary] : [];
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={state} {...swap}>
        {state === "ready" ? (
          points.length ? (
            <BriefPoints points={points} />
          ) : (
            <Card className="flex items-center gap-3.5 py-4 text-sm text-t2 max-sm:p-4" data-brief="ready">
              <Mark size={16} className="shrink-0" />
              Hermes had nothing to add.
            </Card>
          )
        ) : state === "loading" ? (
          <Reading id={mail.id} />
        ) : state === "error" ? (
          <Card className="flex items-center gap-3.5 py-3 pr-3 max-sm:pl-4" data-brief="error">
            <Mark size={16} className="shrink-0 opacity-40" />
            <span className="min-w-0 flex-1 text-sm text-t2">Hermes couldn't read this.</span>
            <Button variant="soft" data-action="brief-retry" onClick={() => askHermes(mail.id)}>
              Try again
            </Button>
          </Card>
        ) : (
          <motion.button
            type="button"
            data-action="ask-hermes"
            onClick={() => askHermes(mail.id)}
            whileTap={{ scale: 0.985 }}
            className="group flex h-[52px] w-full items-center gap-3.5 rounded-xl border border-line bg-card px-5 text-left transition-colors duration-150 hover:border-line-2 hover:bg-card-hover max-sm:px-4"
          >
            <Mark size={16} className="shrink-0 opacity-60 transition-opacity duration-150 group-hover:opacity-100" />
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-t2 transition-colors duration-150 group-hover:text-t1">
              Ask Hermes to read this
            </span>
            <Kbd className="max-sm:hidden">H</Kbd>
          </motion.button>
        )}
      </motion.div>
    </AnimatePresence>
  );
}

function Reading({ id }: { id: string }) {
  if (!briefStartedAt.has(id)) briefStartedAt.set(id, Date.now());
  const started = briefStartedAt.get(id)!;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const secs = Math.max(0, Math.floor((now - started) / 1000));
  const elapsed = secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, "0")}s`;

  return (
    <Card
      role="status"
      aria-live="polite"
      data-brief="loading"
      className="flex h-[52px] items-center gap-3.5 py-0 max-sm:px-4"
    >
      <motion.span
        className="flex shrink-0"
        animate={{ opacity: [0.45, 1, 0.45], scale: [0.92, 1, 0.92] }}
        transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
      >
        <Mark size={16} />
      </motion.span>
      <motion.span
        className="min-w-0 flex-1 truncate bg-clip-text text-sm font-medium text-transparent"
        style={{
          backgroundImage:
            "linear-gradient(90deg, var(--color-t3) 0%, var(--color-t3) 35%, var(--color-t1) 50%, var(--color-t3) 65%, var(--color-t3) 100%)",
          backgroundSize: "250% 100%",
        }}
        animate={{ backgroundPosition: ["100% 0%", "0% 0%"] }}
        transition={{ duration: 2.4, repeat: Infinity, ease: "linear" }}
      >
        {secs < 45 ? "Hermes is reading the conversation" : "Still reading, long threads take a while"}
      </motion.span>
      <span className="shrink-0 text-xs tabular-nums text-t4">{elapsed}</span>
    </Card>
  );
}
