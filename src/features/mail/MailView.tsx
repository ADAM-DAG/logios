import { MailDesk } from "./MailDesk";
import { History } from "./History";

import { Segmented } from "@/ui";
import { settings } from "@/lib/services";
import { Connect } from "@/features/home/Overview";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useState } from "react";
import { useHotkeys } from "@/lib/hotkeys";
import { usePhone } from "@/lib/media";
import { easeOut, spring } from "@/lib/motion";
import { useStore } from "@/lib/store";
import { MailList } from "./MailList";
import { Reader } from "./Reader";
import { archive, askHermes, commitReply, currentList, snooze, useMailUi, writeReply } from "./mailUi";

const isDraft = (el: Element | null) => el instanceof HTMLElement && el.matches("[data-draft]");

/** Imported history is independent of the connected IMAP inboxes. */
export default function MailView() {
  const count = useStore((s) => s.overview?.history?.total);
  const connected = useStore((s) => s.overview?.services.some((x) => x.id === "mail"));
  const [tab, choose] = useState<"inbox" | "history" | undefined>();
  const desk = useStore((s) => s.live && s.overview?.mailDesk);
  if (desk && connected) return <MailDesk history={!!count} focus={<Inbox />} />;
  if (!count) return <Inbox />;
  const active = tab ?? (connected ? "inbox" : "history");
  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="flex items-center gap-2 px-3 h-12 border-b border-line shrink-0">
        <Segmented
          size="sm"
          items={[
            { value: "inbox", label: "Inbox" },
            { value: "history", label: "History", count },
          ]}
          value={active}
          onChange={choose}
        />
        <button className="text-xs text-t2 ml-auto" onClick={() => settings("migration")}>
          Import
        </button>
      </div>
      <div className="relative flex-1 min-h-0">{active === "history" ? <History /> : <Inbox />}</div>
    </div>
  );
}

function Inbox() {
  const phone = usePhone();
  const readerOpen = useStore((s) => s.readerOpen);
  const blocked = useStore((s) => s.paletteOpen || s.subscriptionsOpen || (phone && s.chatOpen));

  const current = () => {
    const s = useStore.getState();
    const list = currentList();
    return { s, list, mail: list.find((m) => m.id === s.selectedMailId) };
  };

  const step = useCallback(
    (delta: 1 | -1) => {
      const { s, list, mail } = current();
      if (list.length === 0) return;
      const i = mail ? list.indexOf(mail) : -1;
      const next = list[Math.min(list.length - 1, Math.max(0, i + delta))];
      if (!next || next.id === mail?.id) return;
      if (phone) s.selectMail(next.id);
      else useStore.setState({ selectedMailId: next.id });
      requestAnimationFrame(() =>
        document.querySelector(`[data-mail-id="${next.id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
      );
    },
    [phone],
  );

  const focusDraft = (e: KeyboardEvent) => {
    const { s, mail } = current();
    if (!mail) return;
    // Live: R / Enter start a reply of his own when Hermes hasn't drafted one.
    if (mail.draft === undefined && !(s.live && (e.key === "r" || e.key === "R"))) return;
    const active = document.activeElement;
    // Enter on a focused button belongs to that button.
    if (e.key === "Enter" && active && active !== document.body && !active.matches("[data-mail-id]")) return;
    e.preventDefault();
    if (phone && !useStore.getState().readerOpen) useStore.getState().setReaderOpen(true);
    if (mail.draft === undefined) writeReply(mail.id);
    else useMailUi.setState((u) => ({ focusDraft: u.focusDraft + 1 }));
  };

  useHotkeys(
    {
      j: () => step(1),
      ArrowDown: (e) => {
        e.preventDefault();
        step(1);
      },
      k: () => step(-1),
      ArrowUp: (e) => {
        e.preventDefault();
        step(-1);
      },
      e: () => {
        const { mail } = current();
        if (mail) archive(mail.id);
      },
      s: () => {
        const { mail } = current();
        if (mail) snooze(mail.id);
      },
      r: focusDraft,
      h: () => {
        const { s, mail } = current();
        if (!s.live || !mail) return;
        if (mail.briefState === "loading" || (mail.briefState === "ready" && mail.brief.length)) return;
        askHermes(mail.id);
      },
      d: () => {
        const { s, mail } = current();
        if (s.live && mail && mail.bucket === "needs") void s.draftWithHermes(mail.id);
      },
      o: () => {
        const { s, mail } = current();
        if (s.live && mail?.url) window.open(mail.url, "_blank", "noopener,noreferrer");
      },
      Enter: focusDraft,
      "mod+Enter": (e) => {
        const { mail } = current();
        if (!mail?.draft?.trim() || mail.draftSaved) return;
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
        commitReply(mail.id);
      },
      Escape: () => {
        const active = document.activeElement as HTMLElement | null;
        if (isDraft(active)) active?.blur();
        else if (phone && useStore.getState().readerOpen) useStore.getState().setReaderOpen(false);
      },
    },
    !blocked,
  );

  const connected = useStore((s) => s.overview?.services.some((service) => service.id === "mail"));
  if (!connected) return <Connect mail />;
  if (phone) {
    return (
      <div className="absolute inset-0 overflow-hidden">
        <motion.div
          className="absolute inset-0"
          animate={readerOpen ? { x: "-22%", opacity: 0.4 } : { x: 0, opacity: 1 }}
          transition={spring.smooth}
          inert={readerOpen}
        >
          <MailList />
        </motion.div>
        <AnimatePresence>
          {readerOpen && (
            <motion.div
              key="reader"
              className="absolute inset-0 z-10 bg-bg"
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%", transition: { duration: 0.24, ease: easeOut } }}
              transition={spring.smooth}
            >
              <Reader onStep={step} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 grid grid-cols-[380px_minmax(0,1fr)] max-lg:grid-cols-[320px_minmax(0,1fr)]">
      <div className="min-h-0 border-r border-line">
        <MailList />
      </div>
      <div className="min-h-0 min-w-0">
        <Reader onStep={step} />
      </div>
    </div>
  );
}
