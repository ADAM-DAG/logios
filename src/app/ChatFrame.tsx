import { Access } from "@/features/chat/Access";
import { Sheet } from "@/ui";
import { AnimatePresence, motion } from "motion/react";
import { Suspense, lazy, useEffect, useState } from "react";
import { fade, spring } from "@/lib/motion";
import { usePhone, useWide } from "@/lib/media";
import { useStore } from "@/lib/store";
import { Boundary } from "./Boundary";

const ChatPanel = lazy(() => import("@/features/chat/ChatPanel"));

export const CHAT_WIDTH = 400;

const panel = (
  <Boundary>
    <Suspense fallback={null}>
      <ChatPanel />
    </Suspense>
  </Boundary>
);

/**
 * Where the Logios chat lives:
 *  - wide screens: docked on the right, pushing the page over
 *  - medium: slides over the page from the right
 *  - phones: full screen, rising from the bottom
 */
export function ChatFrame() {
  const [access, showAccess] = useState(false);
  useEffect(() => {
    const show = () => showAccess(true);
    window.addEventListener("logios:access", show);
    return () => window.removeEventListener("logios:access", show);
  }, []);
  return <>
      <Sheet title="Chat access" open={access} onOpenChange={showAccess}>
        <div className="p-5"><Access /></div>
      </Sheet>
      <ResponsiveChat />
    </>;
}

function ResponsiveChat() {
  const open = useStore((s) => s.chatOpen);
  const setOpen = useStore((s) => s.setChatOpen);
  const wide = useWide();
  const phone = usePhone();
  // Keep the composer alive after first use, including a half-written message.
  const [opened, setOpened] = useState(open);
  useEffect(() => {
    if (open) setOpened(true);
  }, [open]);

  if (wide) {
    return (
      <motion.aside
        aria-label="Logios chat"
        aria-hidden={!open}
        inert={!open}
        initial={false}
        animate={{ width: open ? CHAT_WIDTH : 0 }}
        transition={spring.smooth}
        className="shrink-0 overflow-hidden"
      >
        <div style={{ width: CHAT_WIDTH }} className="h-full border-l border-line bg-raise">
          {(open || opened) && panel}
        </div>
      </motion.aside>
    );
  }

  const from = phone ? { y: "100%" } : { x: "100%" };
  const to = phone ? { y: 0 } : { x: 0 };
  return (
    <AnimatePresence>
      {open && (
        <>
          {!phone && (
            <motion.div
              key="scrim"
              className="fixed inset-0 top-[52px] z-20 bg-black/50"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={fade}
              onClick={() => setOpen(false)}
            />
          )}
          <motion.aside
            key="chat"
            aria-label="Logios chat"
            initial={from}
            animate={to}
            exit={from}
            transition={spring.smooth}
            style={phone ? undefined : { width: CHAT_WIDTH }}
            className={
              phone
                ? "fixed inset-x-0 bottom-[calc(57px+env(safe-area-inset-bottom))] top-0 z-20 bg-raise"
                : "fixed bottom-0 right-0 top-[52px] z-20 border-l border-line bg-raise shadow-pop"
            }
          >
            {panel}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
