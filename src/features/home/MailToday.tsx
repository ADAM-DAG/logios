import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { spring } from "@/lib/motion";
import { mailCount, useStore, type MailTab } from "@/lib/store";
import { Button, Card, CardHeader, Ticker } from "@/ui";
import { SourceNote } from "./sources";

interface Segment {
  id: string;
  label: string;
  count: number;
  tab: MailTab;
}

/** White at decreasing strength, one step per segment. */
const shade = [0.92, 0.6, 0.4, 0.27, 0.18, 0.11, 0.07];
const colorOf = (i: number) => `rgb(255 255 255 / ${shade[Math.min(i, shade.length - 1)]})`;

export function MailToday() {
  const mails = useStore((s) => s.mails);
  const handled = useStore((s) => s.handled);
  const live = useStore((s) => s.live);
  const needsTotal = useStore((s) => mailCount(s, "needs"));
  const fyiTotal = useStore((s) => mailCount(s, "fyi"));
  const go = useStore((s) => s.go);
  const setMailTab = useStore((s) => s.setMailTab);
  const [hot, setHot] = useState<string | null>(null);

  const segments = useMemo<Segment[]>(() => {
    let needs = 0;
    let fyi = 0;
    let done = 0;
    for (const m of mails) {
      if (m.state !== "open") done++;
      else if (m.bucket === "needs") needs++;
      else fyi++;
    }
    return [
      { id: "needs", label: "Need you", count: Math.max(needs, needsTotal), tab: "needs" as const },
      { id: "fyi", label: "FYI", count: Math.max(fyi, fyiTotal), tab: "fyi" as const },
      ...handled.map((h) => ({ id: h.id, label: h.label, count: h.count, tab: "handled" as const })),
      // What he closed out himself today, so the total holds steady as he works.
      { id: "done", label: "Done", count: done, tab: "handled" as const },
    ];
  }, [mails, handled, needsTotal, fyiTotal]);

  const total = segments.reduce((a, s) => a + s.count, 0);
  const visible = segments.filter((s) => s.count > 0 || s.id !== "done");
  const open = (tab: MailTab) => {
    setMailTab(tab);
    go("mail");
  };

  return (
    <Card role="region" aria-label="Mail today" onMouseLeave={() => setHot(null)} data-card="mail-today">
      <CardHeader
        title={live ? "Inbox" : "Mail today"}
        count={live ? undefined : <Ticker value={total} />}
        action={
          <Button variant="ghost" data-action="open-mail" onClick={() => go("mail")} className="-mr-2.5">
            Open
          </Button>
        }
        className="mb-4"
      />
      <SourceNote id="mail" className="-mt-1 mb-3" />
      <div className="flex h-1.5 gap-0.5" role="img" aria-label={visible.map((s) => `${s.label} ${s.count}`).join(", ")}>
        {visible.map((s, i) => (
          <motion.span
            key={s.id}
            data-mail-seg={s.id}
            onMouseEnter={() => setHot(s.id)}
            className="h-full min-w-0 rounded-[2px] transition-opacity duration-150"
            style={{ background: colorOf(i), flexBasis: 0, opacity: hot && hot !== s.id ? 0.3 : 1 }}
            initial={{ flexGrow: 0 }}
            animate={{ flexGrow: s.count, transition: { ...spring.data, delay: 0.12 + i * 0.04 } }}
          />
        ))}
      </div>
      <ul className="-mb-1 mt-3 grid grid-cols-2 gap-x-5 gap-y-0">
        {visible.map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              data-mail-legend={s.id}
              onMouseEnter={() => setHot(s.id)}
              onFocus={() => setHot(s.id)}
              onBlur={() => setHot(null)}
              onClick={() => open(s.tab)}
              className={cn(
                "-mx-1.5 flex h-7 w-[calc(100%+12px)] items-center gap-2 rounded-md px-1.5 text-left text-sm transition-[opacity,background-color] duration-150 hover:bg-hover",
                hot && hot !== s.id && "opacity-40",
              )}
            >
              <span aria-hidden className="size-2 shrink-0 rounded-[2px]" style={{ background: colorOf(i) }} />
              <span className="min-w-0 flex-1 truncate text-t2">{s.label}</span>
              <span className="shrink-0 font-medium tabular-nums text-t1">{s.count}</span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
