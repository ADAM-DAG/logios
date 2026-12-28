import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

type Entry = { top: number; height: number; heading: string; id: string };

// Keep a few rows above and below the viewport for trackpad flicks and arrow keys.
// The scroll area includes offline notices and pagination outside this window.
export function MessageWindow<T extends Entry>({
  entries,
  children,
}: {
  entries: T[];
  children: (entry: T) => ReactNode;
}) {
  const block = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState([0, 16]);
  useLayoutEffect(() => {
    const element = block.current!;
    const parent = element.parentElement!;
    function measure() {
      const top = parent.scrollTop - element.offsetTop;
      let low = 0,
        high = entries.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (entries[mid].top + entries[mid].height <= top) low = mid + 1;
        else high = mid;
      }
      const start = Math.max(0, low - 5);
      let end = low;
      while (end < entries.length && entries[end].top < top + parent.clientHeight) end++;
      end = Math.min(entries.length, end + 5);
      setRange((prev) => (prev[0] === start && prev[1] === end ? prev : [start, end]));
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    parent.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      parent.removeEventListener("scroll", measure);
    };
  }, [entries]);
  const last = entries.at(-1);
  return (
    <div ref={block} className="relative" style={{ height: last ? last.top + last.height : 0 }}>
      {entries.slice(...range).map((entry) => (
        <div key={entry.id} className="absolute inset-x-0" style={{ top: entry.top, height: entry.height }}>
          {entry.heading && (
            <h3 className="px-3 h-8 flex items-center text-xs font-medium text-t2">{entry.heading}</h3>
          )}
          {children(entry)}
        </div>
      ))}
    </div>
  );
}
