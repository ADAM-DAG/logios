import { Dialog } from "radix-ui";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { fade, spring } from "@/lib/motion";
import { usePhone } from "@/lib/media";
import { IconButton } from "./IconButton";

/**
 * Panel that slides in from the right (from the bottom on phones) over a
 * dimmed page. For secondary flows: managing subscriptions, thread details.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  width = 440,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  width?: number;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const phone = usePhone();
  const from = phone ? { y: "100%" } : { x: "100%" };
  const to = phone ? { y: 0 } : { x: 0 };
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-black/60"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={fade}
              />
            </Dialog.Overlay>
            <Dialog.Content
              asChild
              forceMount
              aria-describedby={undefined}
              // Focus the panel itself, not the Close button, so its tooltip
              // doesn't pop on open and swallow the first Escape.
              onOpenAutoFocus={(e) => {
                e.preventDefault();
                (e.currentTarget as HTMLElement | null)?.focus();
              }}
            >
              <motion.div
                tabIndex={-1}
                style={phone ? undefined : { width }}
                className={cn(
                  "fixed z-50 flex flex-col bg-raise shadow-pop outline-none",
                  phone
                    ? "inset-x-0 bottom-0 max-h-[92dvh] rounded-t-xl"
                    : "inset-y-0 right-0 max-w-[100vw] border-l border-line",
                )}
                initial={from}
                animate={to}
                exit={from}
                transition={spring.smooth}
              >
                <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-line pl-5 pr-2.5">
                  <div className="min-w-0 flex-1">
                    <Dialog.Title className="truncate text-base font-semibold">{title}</Dialog.Title>
                  </div>
                  <Dialog.Close asChild>
                    <IconButton label="Close" shortcut="Esc">
                      <X size={16} strokeWidth={1.5} />
                    </IconButton>
                  </Dialog.Close>
                </header>
                {description && <Dialog.Description className="px-5 pt-4 text-sm text-t2">{description}</Dialog.Description>}
                <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
                {footer && <footer className="shrink-0 border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</footer>}
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
