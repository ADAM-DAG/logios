import { cn } from "@/lib/cn";
import { Tip } from "@/ui";

export interface StatusItem {
  id: string;
  /** The figure, set in t1. */
  value?: React.ReactNode;
  /** What it counts, set in t3 after the figure. */
  label: React.ReactNode;
  /** A short state next to the item, e.g. "ahead of pace". */
  note?: React.ReactNode;
  tone?: "warn";
  tip?: string;
  onClick: () => void;
}

/**
 * One slim row of figures at the top of a view. Each is a link to the place
 * it counts. Replaces the old strip of big numbers: the cards below carry the
 * weight, this is the glance.
 */
export function StatusLine({ items, className }: { items: StatusItem[]; className?: string }) {
  return (
    <nav aria-label="Summary" className={cn("-mx-2 flex flex-wrap items-center gap-x-1 gap-y-0.5", className)}>
      {items.map((item) => {
        const button = (
          <button
            key={item.id}
            type="button"
            data-status={item.id}
            onClick={item.onClick}
            className="group flex h-8 min-w-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-sm transition-colors duration-150 hover:bg-hover"
          >
            {item.tone === "warn" && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warn" />}
            {item.value !== undefined && <span className="font-medium tabular-nums text-t1">{item.value}</span>}
            <span className="text-t3 transition-colors duration-150 group-hover:text-t2">{item.label}</span>
            {item.note}
          </button>
        );
        return item.tip ? (
          <Tip key={item.id} label={item.tip} side="bottom">
            {button}
          </Tip>
        ) : (
          button
        );
      })}
    </nav>
  );
}
