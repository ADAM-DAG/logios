import { useStore } from "@/lib/store";
import { Ticker } from "@/ui";
import { StatusLine, type StatusItem } from "@/features/home/StatusLine";
import { useCodeThreads } from "./data";

export const scrollToSection = (id: string) =>
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

/** The same slim status line as Home. Each figure jumps to the part of the page it counts. */
export function Summary() {
  const { live, top, subs, waiting } = useCodeThreads();
  const settledTotal = useStore((s) => s.settledTotal);
  const startedToday = useStore((s) => s.startedToday);

  const items: StatusItem[] = [
    {
      id: "waiting",
      value: <Ticker value={waiting.length} />,
      label: "waiting on you",
      tone: waiting.length > 0 ? "warn" : undefined,
      onClick: () => scrollToSection("code-waiting"),
    },
    {
      id: "running",
      value: <Ticker value={top.length} />,
      label: subs.length > 0 ? `running, ${subs.length} sub-agent${subs.length === 1 ? "" : "s"}` : "running",
      onClick: () => scrollToSection("code-running"),
    },
    {
      id: "open",
      value: <Ticker value={live.filter((t) => !t.parentId).length} />,
      label: "open threads",
      onClick: () => scrollToSection("code-threads"),
    },
    { id: "today", value: <Ticker value={startedToday} />, label: "started today", onClick: () => scrollToSection("code-activity") },
    { id: "settled", value: <Ticker value={settledTotal} />, label: "settled", onClick: () => scrollToSection("code-finished") },
  ];
  return <StatusLine items={items} />;
}
