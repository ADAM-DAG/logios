import { AnimatePresence, animate, motion, useMotionValue } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { dayLabel } from "@/lib/format";
import { easeOut, fade, spring } from "@/lib/motion";
import { Swatch } from "./Legend";
import { clamp, niceMax } from "./scale";
import type { Series } from "./series";

export interface BarDatum {
  /** Start of day, ms. Also the stable key of the column. */
  date: number;
  values: Record<string, number>;
}

/** Width of the y-axis label gutter. Shared so neighbouring charts line up. */
export const GUTTER = 30;
const GAP = 2;
const RADIUS = 3;

const isToday = (ms: number) => new Date(ms).toDateString() === new Date().toDateString();
const shortDay = (ms: number) => (isToday(ms) ? "Today" : dayLabel(ms));
const longDay = (ms: number) =>
  isToday(ms) ? "Today" : new Date(ms).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/**
 * Daily bar chart. Stacks `series` in the order given, grows from the
 * baseline on mount, reflows smoothly when `data` changes length, and shows
 * a tooltip for the hovered (or tapped, or arrow-keyed) day.
 */
export function BarChart({
  data,
  series,
  format,
  axisFormat = format,
  height = 160,
  focus,
  label,
  className,
}: {
  data: BarDatum[];
  series: Series[];
  format: (n: number) => string;
  axisFormat?: (n: number) => string;
  height?: number;
  /** Series key to bring forward (legend hover). */
  focus?: string | null;
  /** Accessible name. */
  label: string;
  className?: string;
}) {
  const totals = data.map((d) => series.reduce((a, s) => a + (d.values[s.key] ?? 0), 0));
  const max = niceMax(Math.max(0, ...totals));
  const [active, setActive] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const cols = useRef<(HTMLDivElement | null)[]>([]);
  const firstPaint = useRef(true);
  useEffect(() => {
    firstPaint.current = false;
  }, []);

  // A new range invalidates the hovered index.
  const dataKey = data.map((d) => d.date).join();
  useEffect(() => setActive(null), [dataKey]);

  // Touch: tap elsewhere to dismiss. Scrolling moves the bar away from the tooltip.
  useEffect(() => {
    if (active === null) return;
    const down = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setActive(null);
    };
    const scroll = () => setActive(null);
    document.addEventListener("pointerdown", down);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", scroll);
    return () => {
      document.removeEventListener("pointerdown", down);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", scroll);
    };
  }, [active]);

  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const el = active === null ? null : cols.current[active];
    if (!el || active === null) return setAnchor(null);
    const r = el.getBoundingClientRect();
    setAnchor({ x: r.left + r.width / 2, y: r.bottom - (totals[active] / max) * height });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, max, height]);

  const mid = Math.floor((data.length - 1) / 2);
  const ticks = [0, 0.5, 1];
  const shown = active !== null ? data[active] : null;

  return (
    <div
      ref={root}
      role="img"
      aria-label={label}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const step = e.key === "ArrowLeft" ? -1 : 1;
        setActive((a) => clamp((a ?? (step > 0 ? -1 : data.length)) + step, 0, data.length - 1));
      }}
      onBlur={() => setActive(null)}
      className={cn("relative select-none rounded-md outline-offset-4", className)}
      style={{ paddingLeft: GUTTER }}
    >
      <div className="relative" style={{ height }} onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}>
        {ticks.map((f) => (
          <div key={f} className="absolute inset-x-0 h-px bg-line" style={{ bottom: f * height }}>
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span
                key={axisFormat(max * f)}
                className="absolute right-full mr-2 -translate-y-1/2 text-2xs tabular-nums text-t4"
                initial={{ opacity: 0, y: f === 0 ? 0 : 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: f === 0 ? 0 : -4 }}
                transition={fade}
              >
                {f === 0 ? "0" : axisFormat(max * f)}
              </motion.span>
            </AnimatePresence>
          </div>
        ))}

        <div className="absolute inset-0 flex">
          <AnimatePresence mode="popLayout">
            {data.map((d, i) => {
              const delay = firstPaint.current ? 0.1 + i * 0.022 : 0;
              const segs = stack(d, series, max, height);
              return (
                <motion.div
                  key={d.date}
                  ref={(el) => {
                    cols.current[i] = el;
                  }}
                  data-day={d.date}
                  layout="position"
                  className="relative flex h-full min-w-0 flex-1 justify-center"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.14, ease: easeOut } }}
                  transition={{ layout: spring.smooth, opacity: fade }}
                  onPointerEnter={(e) => e.pointerType === "mouse" && setActive(i)}
                  onPointerDown={(e) => e.pointerType !== "mouse" && setActive((a) => (a === i ? null : i))}
                >
                  <div
                    className="relative h-full w-[58%] max-w-4 transition-opacity duration-150"
                    style={{ opacity: active !== null && active !== i ? 0.32 : 1 }}
                  >
                    {segs.map((s) => (
                      <motion.div
                        key={s.key}
                        className="absolute inset-x-0 bottom-0 transition-opacity duration-150"
                        style={{
                          background: s.color,
                          borderTopLeftRadius: s.top ? RADIUS : 0,
                          borderTopRightRadius: s.top ? RADIUS : 0,
                          opacity: focus && focus !== s.key ? 0.25 : 1,
                        }}
                        initial={{ height: 0, y: 0 }}
                        animate={{ height: s.h, y: -s.b }}
                        transition={{ ...spring.data, delay }}
                      />
                    ))}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </div>

      <div className="relative mt-2 h-4 text-2xs tabular-nums text-t4">
        {[0, mid, data.length - 1].map((i, n) => {
          const d = data[i];
          if (!d) return null;
          const pos = ((i + 0.5) / data.length) * 100;
          return (
            <motion.span
              key={n}
              className={cn(
                "absolute top-0 whitespace-nowrap",
                n === 1 && "-translate-x-1/2",
                n === 2 && "-translate-x-full",
              )}
              initial={false}
              animate={{ left: n === 0 ? `calc(${pos}% - 8px)` : n === 2 ? `calc(${pos}% + 8px)` : `${pos}%` }}
              transition={spring.smooth}
            >
              {n === 0 && data.length > 1 ? dayLabel(d.date) : shortDay(d.date)}
            </motion.span>
          );
        })}
      </div>

      <ChartTooltip anchor={anchor}>
        {shown && (
          <>
            <div className="mb-1.5 text-t3">{longDay(shown.date)}</div>
            {series.map((s) => (
              <div key={s.key} className="flex h-5 items-center gap-2">
                <Swatch color={s.color} provider={s.key} />
                <span className="text-t2">{s.name}</span>
                <span className="ml-auto pl-5 tabular-nums text-t1">{format(shown.values[s.key] ?? 0)}</span>
              </div>
            ))}
            {series.length > 1 && (
              <div className="mt-1.5 flex h-5 items-center border-t border-line pt-1.5">
                <span className="text-t2">Total</span>
                <span className="ml-auto pl-5 font-medium tabular-nums text-t1">{format(totals[active!])}</span>
              </div>
            )}
          </>
        )}
      </ChartTooltip>
    </div>
  );
}

/** Pixel geometry of one stacked column: a 2px gap between segments, radius on the top one. */
function stack(d: BarDatum, series: Series[], max: number, height: number) {
  const present = series.filter((s) => (d.values[s.key] ?? 0) > 0);
  let cum = 0;
  return present.map((s, k) => {
    const from = (cum / max) * height;
    cum += d.values[s.key];
    const to = (cum / max) * height;
    const b = from + (k > 0 ? GAP : 0);
    return { key: s.key, color: s.color, b, h: Math.max(k > 0 ? 0 : 1, to - b), top: k === present.length - 1 };
  });
}

/**
 * Floating tooltip anchored to a point (the top centre of a bar). Glides
 * between bars, flips below when there is no room above, stays on screen.
 */
function ChartTooltip({ anchor, children }: { anchor: { x: number; y: number } | null; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const visible = useRef(false);
  const last = useRef<React.ReactNode>(null);
  if (anchor) last.current = children;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!anchor || !el) {
      visible.current = false;
      return;
    }
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const tx = clamp(anchor.x - w / 2, 8, window.innerWidth - w - 8);
    let ty = anchor.y - h - 10;
    if (ty < 60) ty = anchor.y + 10;
    ty = clamp(ty, 8, window.innerHeight - h - 8);
    if (!visible.current) {
      x.set(tx);
      y.set(ty);
      visible.current = true;
    } else {
      animate(x, tx, spring.snappy);
      animate(y, ty, spring.snappy);
    }
  });

  return createPortal(
    <motion.div
      ref={ref}
      aria-hidden
      className="pointer-events-none fixed left-0 top-0 z-[80] min-w-[160px] rounded-lg bg-raise-3 px-3 py-2.5 text-xs shadow-pop"
      style={{ x, y }}
      initial={false}
      animate={anchor ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.97 }}
      transition={fade}
    >
      {last.current}
    </motion.div>,
    document.body,
  );
}
