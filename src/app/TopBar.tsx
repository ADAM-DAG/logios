import { MessageCircle, Search, Settings } from "lucide-react";
import { macSettings, settings } from "@/lib/services";
import { useStore, mailCount, threadsBy } from "@/lib/store";
import type { Route } from "@/lib/types";
import { Button, IconButton, Kbd, Mark, Segmented, Wordmark, type SegmentedItem } from "@/ui";

export function TopBar({ preload }: { preload: (route: Route) => void }) {
  const route = useStore((s) => s.route);
  const go = useStore((s) => s.go);
  const chatOpen = useStore((s) => s.chatOpen);
  const toggleChat = useStore((s) => s.toggleChat);
  const setPaletteOpen = useStore((s) => s.setPaletteOpen);
  const needs = useStore((s) => mailCount(s, "needs"));
  const waiting = useStore((s) => threadsBy(s.threads, "waiting").length);

  const tabs: SegmentedItem<Route>[] = [
    { value: "home", label: "Home" },
    { value: "mail", label: "Mail", count: needs || undefined },
    { value: "code", label: "Code", count: waiting || undefined },
    { value: "machines", label: "Machines" },
  ];

  return (
    <header className="relative z-10 flex h-[52px] shrink-0 items-center border-b border-line pl-5 pr-3 max-sm:pl-4 max-sm:pr-2">
      <button onClick={() => go("home")} className="flex items-center gap-2.5 text-[15px] font-semibold text-t1" aria-label="Logios, home">
        <Mark size={18} />
        <Wordmark />
      </button>

      <nav className="absolute left-1/2 -translate-x-1/2 max-sm:hidden">
          <Segmented items={tabs} value={route} onChange={go} onIntent={preload} />
      </nav>

      <div className="ml-auto flex items-center gap-1.5">
        {!macSettings && <IconButton label="Services" onClick={() => settings()}>
          <Settings size={16} strokeWidth={1.5} />
        </IconButton>}
        <IconButton label="Search and commands" shortcut="⌘K" onClick={() => setPaletteOpen(true)}>
          <Search size={16} strokeWidth={1.5} />
        </IconButton>
        <Button
          size="md"
          variant="soft"
          onClick={toggleChat}
          aria-pressed={chatOpen}
          className={chatOpen ? "bg-fill-2 max-sm:hidden" : "max-sm:hidden"}
        >
          <MessageCircle size={15} strokeWidth={1.6} />
          Ask
          <Kbd>⌘J</Kbd>
        </Button>
      </div>
    </header>
  );
}
