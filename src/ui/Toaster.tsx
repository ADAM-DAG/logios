import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";
import { spring } from "@/lib/motion";
import { useStore } from "@/lib/store";
import type { Toast } from "@/lib/types";
import { useHotkeys } from "@/lib/hotkeys";
import { Kbd } from "./Kbd";

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useStore((s) => s.dismissToast);
  useEffect(() => {
    const t = window.setTimeout(() => dismiss(toast.id), 4200);
    return () => window.clearTimeout(t);
  }, [toast.id, dismiss]);
  return (
    <motion.div
      layout
      role="status"
      initial={{ opacity: 0, y: 16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.14 } }}
      transition={spring.snappy}
      className="pointer-events-auto flex h-10 items-center gap-2 rounded-lg bg-raise-3 pl-3.5 pr-1.5 text-sm shadow-pop"
    >
      <span>{toast.message}</span>
      {toast.link && (
        <a
          href={toast.link.href}
          target="_blank"
          rel="noreferrer"
          onClick={() => dismiss(toast.id)}
          className="flex h-7 items-center rounded-md px-2 font-medium text-t2 transition-colors hover:bg-fill hover:text-t1"
        >
          {toast.link.label}
        </a>
      )}
      {toast.undo && (
        <button
          onClick={() => {
            toast.undo?.();
            dismiss(toast.id);
          }}
          className="flex h-7 items-center gap-1.5 rounded-md px-2 font-medium text-t2 transition-colors hover:bg-fill hover:text-t1"
        >
          Undo <Kbd className="max-sm:hidden">Z</Kbd>
        </button>
      )}
    </motion.div>
  );
}

/** Bottom-centre stack of confirmations. Press Z to undo the latest. */
export function Toaster() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  useHotkeys({
    z: () => {
      const last = [...toasts].reverse().find((t) => t.undo);
      if (!last) return;
      last.undo?.();
      dismiss(last.id);
    },
  });
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[70] flex flex-col items-center gap-2 max-sm:bottom-[84px]">
      <AnimatePresence mode="popLayout">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} />
        ))}
      </AnimatePresence>
    </div>
  );
}
