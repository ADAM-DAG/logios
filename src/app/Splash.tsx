import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { easeOut } from "@/lib/motion";
import { useStore } from "@/lib/store";
import { AsciiMark, useDecode } from "@/ui";

// The full intro plays once per browser session; after that the splash only
// covers the moment before the first snapshot lands.
const SEEN = "logios.intro";
function hasSeen() {
  try {
    return sessionStorage.getItem(SEEN) === "1";
  } catch {
    return true;
  }
}

/** Covers the first moment so sample data never flashes on the live board. */
export function Splash() {
  const booted = useStore((s) => s.booted);
  const [seen] = useState(hasSeen);
  const [held, setHeld] = useState(!seen);
  useEffect(() => {
    if (seen) return;
    try {
      sessionStorage.setItem(SEEN, "1");
    } catch {
      /* private mode */
    }
    const t = window.setTimeout(() => setHeld(false), 1150);
    return () => window.clearTimeout(t);
  }, []);
  const show = !booted || held;

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="splash"
          className="fixed inset-0 z-50 grid place-items-center bg-bg"
          exit={{ opacity: 0, transition: { duration: 0.35, ease: easeOut } }}
          data-splash
        >
          <motion.div
            className="flex flex-col items-center"
            exit={{ scale: 1.04, filter: "blur(4px)", transition: { duration: 0.35, ease: easeOut } }}
          >
            <AsciiMark rows={24} duration={seen ? 300 : 950} className="text-[11px] text-t1" />
            <Name delay={seen ? 0 : 350} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Name({ delay }: { delay: number }) {
  const [go, setGo] = useState(delay === 0);
  useEffect(() => {
    const t = window.setTimeout(() => setGo(true), delay);
    return () => window.clearTimeout(t);
  }, [delay]);
  const text = useDecode("logios", { duration: 600, run: go });
  return (
    <motion.p
      initial={{ opacity: 0 }}
      animate={{ opacity: go ? 1 : 0 }}
      transition={{ duration: 0.2 }}
      className="mt-6 font-mono text-sm tracking-[0.3em] text-t3"
    >
      {text}
    </motion.p>
  );
}
