import { ConnectionStatus } from "./ConnectionStatus";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Tooltip } from "radix-ui";
import { Suspense, lazy, useEffect, useRef } from "react";
import { useHotkeys } from "@/lib/hotkeys";
import { page } from "@/lib/motion";
import { useStore } from "@/lib/store";
import { Toaster } from "@/ui/Toaster";
import { BottomTabs } from "./BottomTabs";
import { Boundary } from "./Boundary";
import { ChatFrame } from "./ChatFrame";
import { Splash } from "./Splash";
import { TopBar } from "./TopBar";

const loaders = {
  home: () => import("@/features/home/HomeView"),
  mail: () => import("@/features/mail/MailView"),
  code: () => import("@/features/code/CodeView"),
  machines: () => import("@/features/machines/MachinesView"),
};
const views = {
  home: lazy(loaders.home),
  mail: lazy(loaders.mail),
  code: lazy(loaders.code),
  machines: lazy(loaders.machines),
};
const ORDER = ["home", "mail", "code", "machines"] as const;
const CommandPalette = lazy(() => import("@/features/palette/CommandPalette"));
const SubscriptionsSheet = lazy(() => import("@/features/limits/SubscriptionsSheet"));

export function App() {
  const live = useStore((s) => s.live);
  const route = useStore((s) => s.route);
  const go = useStore((s) => s.go);
  const View = views[route];

  // Tabs slide in from the side they sit on, so moving right feels like moving right.
  const last = useRef(route);
  const dir = useRef(1);
  if (last.current !== route) {
    dir.current = ORDER.indexOf(route) >= ORDER.indexOf(last.current) ? 1 : -1;
    last.current = route;
  }

  // Load the other tabs while idle, so the first switch doesn't wait on the network.
  useEffect(() => {
    const id = window.setTimeout(() => Object.values(loaders).forEach((l) => void l()), 1200);
    return () => window.clearTimeout(id);
  }, []);

  useHotkeys({
    "mod+k": (e) => {
      e.preventDefault();
      useStore.getState().setPaletteOpen(!useStore.getState().paletteOpen);
    },
    "mod+j": (e) => {
      e.preventDefault();
      useStore.getState().toggleChat();
    },
    "1": () => go("home"),
    "2": () => go("mail"),
    "3": () => go("code"),
    "4": () => go("machines"),
  });

  return (
    <MotionConfig reducedMotion="user">
      <Tooltip.Provider delayDuration={450} skipDelayDuration={150}>
        <div className="flex h-dvh flex-col">
          <TopBar />
          <ConnectionStatus />
          {live && (
            <>
              <div className="flex min-h-0 flex-1">
                <main className="relative min-w-0 flex-1">
                  <AnimatePresence initial={false} custom={dir.current}>
                    <motion.div
                      key={route}
                      className="absolute inset-0"
                      custom={dir.current}
                      variants={page}
                      initial="enter"
                      animate="center"
                      exit="leave"
                    >
                      <Boundary key={route}>
                        <Suspense fallback={null}>
                          <View />
                        </Suspense>
                      </Boundary>
                    </motion.div>
                  </AnimatePresence>
                </main>
                <ChatFrame />
              </div>
              <BottomTabs />
            </>
          )}
        </div>
        <Boundary quiet>
          <Suspense fallback={null}>
            <CommandPalette />
            <SubscriptionsSheet />
          </Suspense>
        </Boundary>
        <Toaster />
        <Splash />
      </Tooltip.Provider>
    </MotionConfig>
  );
}
