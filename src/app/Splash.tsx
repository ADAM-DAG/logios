import { AnimatePresence, motion } from "motion/react";
import { fade } from "@/lib/motion";
import { useStore } from "@/lib/store";
import { AsciiMark, useDecode } from "@/ui";

/** Cover the board only while its first snapshot is in flight. */
export function Splash() {
  const booted = useStore((s) => s.booted);

  return (
    <AnimatePresence>
      {!booted && (
        <motion.div
          key="splash"
          className="fixed inset-0 z-50 grid place-items-center bg-bg"
          exit={{ opacity: 0, transition: fade }}
          data-splash
        >
          <motion.div
            className="flex flex-col items-center"
            exit={{ scale: 1.04, transition: fade }}
          >
            <AsciiMark rows={24} duration={300} className="text-[11px] text-t1" />
            <Name />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Name() {
  const text = useDecode("logios", { duration: 300 });
  return (
    <motion.p
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
      className="mt-6 font-mono text-sm tracking-[0.3em] text-t3"
    >
      {text}
    </motion.p>
  );
}
