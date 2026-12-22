import { Code2, House, Mail, MessageCircle, Server } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { spring } from "@/lib/motion";
import { useStore } from "@/lib/store";
import type { Route } from "@/lib/types";

const tabs: { route: Route; label: string; icon: typeof House }[] = [
  { route: "home", label: "Home", icon: House },
  { route: "mail", label: "Mail", icon: Mail },
  { route: "code", label: "Code", icon: Code2 },
  { route: "machines", label: "Machines", icon: Server },
];

/** Phone navigation. Hidden from 640px up, where the top bar has the tabs. */
export function BottomTabs() {
  const route = useStore((s) => s.route);
  const go = useStore((s) => s.go);
  const chatOpen = useStore((s) => s.chatOpen);
  const setChatOpen = useStore((s) => s.setChatOpen);

  const item = (active: boolean, label: string, Icon: typeof House, onClick: () => void) => (
    <motion.button
      key={label}
      onClick={onClick}
      whileTap={{ scale: 0.92 }}
      transition={spring.snappy}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex flex-1 flex-col items-center gap-0.5 py-1.5 text-2xs font-medium transition-colors",
        active ? "text-t1" : "text-t3",
      )}
    >
      <Icon size={22} strokeWidth={active ? 1.9 : 1.5} />
      {label}
    </motion.button>
  );

  return (
    <nav className="z-30 hidden shrink-0 border-t border-line bg-black/85 px-2 pt-1 backdrop-blur-xl pb-safe max-sm:flex">
      {tabs.map((t) =>
        item(route === t.route && !chatOpen, t.label, t.icon, () => {
          setChatOpen(false);
          go(t.route);
        }),
      )}
      {item(chatOpen, "Hermes", MessageCircle, () => setChatOpen(true))}
    </nav>
  );
}
