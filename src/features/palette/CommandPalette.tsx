import { Command } from "cmdk";
import { Activity, CheckCheck, Code2, Gauge, House, Inbox, Mail as MailIcon, MessageCircle, PenLine, Plus, Search, Server, Settings } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Dialog } from "radix-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { usePhone } from "@/lib/media";
import { easeOut, spring } from "@/lib/motion";
import { settings } from "@/lib/services";
import { openMails, useStore } from "@/lib/store";
import type { Mail, Route, Thread } from "@/lib/types";
import { Avatar, Kbd, Mark } from "@/ui";
import { focusComposer, livePrompts, prompts } from "@/features/chat/bus";
import { send } from "@/features/chat/send";
import { ThreadStatus } from "@/features/chat/cards";

/** What happens to focus once the palette has closed. */
type After = { focus: "restore" } | { focus: "chat"; text?: string } | { focus: "none"; then?: () => void };

interface Entry {
  id: string;
  group: "go" | "actions" | "mail" | "threads";
  /** Text matched against the query. */
  search: string;
  render: React.ReactNode;
  run: () => After | void;
  /** Shown without a query (defaults to true). */
  idle?: boolean;
}

const GROUPS: { key: Entry["group"]; heading: string }[] = [
  { key: "go", heading: "Go to" },
  { key: "actions", heading: "Actions" },
  { key: "mail", heading: "Mail" },
  { key: "threads", heading: "Threads" },
];

const ASK = "ask-hermes";
const ROUTES: { route: Route; label: string; key: string; icon: typeof House }[] = [
  { route: "home", label: "Home", key: "1", icon: House },
  { route: "mail", label: "Mail", key: "2", icon: MailIcon },
  { route: "code", label: "Code", key: "3", icon: Code2 },
  { route: "machines", label: "Machines", key: "4", icon: Server },
];

/** Mail rows shown before he types anything, and at most when searching. */
const MAIL_IDLE = 6;
const MAIL_MAX = 8;

const AI_SERVICES = ["hermes", "ollama", "compatible", "chatgpt"];
const LIVE_ICONS = [Inbox, MailIcon, Activity, PenLine];

const STATUS_ORDER: Record<Thread["status"], number> = { waiting: 0, running: 1, finished: 2 };

function Icon({ icon: I }: { icon: typeof House }) {
  return <I size={16} strokeWidth={1.5} className="shrink-0 text-t3" aria-hidden />;
}

/** All query words must appear somewhere in the text. */
function matches(text: string, query: string) {
  const hay = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => hay.includes(word));
}

export default function CommandPalette() {
  const open = useStore((s) => s.paletteOpen);
  const setOpen = useStore((s) => s.setPaletteOpen);
  const mails = useStore((s) => s.mails);
  const threads = useStore((s) => s.threads);
  const live = useStore((s) => s.live);
  const overview = useStore((s) => s.overview);
  const syncError = useStore((s) => s.syncError);
  const model = useStore((s) => s.model);
  const phone = usePhone();
  const chatReady =
    !live ||
    (!syncError &&
      !!overview?.services.some((x) => AI_SERVICES.includes(x.id) && x.status === "up") &&
      (!!model || overview?.chatStatus === "tested" || overview?.chatStatus === "untested"));

  const [query, setQuery] = useState("");
  const [value, setValue] = useState("");
  const after = useRef<After>({ focus: "restore" });
  const list = useRef<HTMLDivElement>(null);

  const entries = useMemo<Entry[]>(() => {
    const s = useStore.getState;
    const finished = threads.filter((t) => t.status === "finished" && !t.settled);
    const out: Entry[] = [];

    for (const r of ROUTES) {
      out.push({
        id: `go-${r.route}`,
        group: "go",
        search: `${r.label} go`,
        render: (
          <>
            <Icon icon={r.icon} />
            <span className="flex-1 truncate">{r.label}</span>
            <Kbd>{r.key}</Kbd>
          </>
        ),
        run: () => {
          s().go(r.route);
          if (phone) s().setChatOpen(false);
        },
      });
    }

    const action = (id: string, label: string, icon: typeof House, run: Entry["run"], trailing?: React.ReactNode, extra = "") =>
      out.push({
        id,
        group: "actions",
        search: `${label} ${extra}`,
        render: (
          <>
            <Icon icon={icon} />
            <span className="flex-1 truncate">{label}</span>
            {trailing}
          </>
        ),
        run,
      });

    action("act-ask", "Ask Logios", MessageCircle, () => {
      s().setChatOpen(true);
      return { focus: "chat" };
    }, <Kbd>⌘J</Kbd>, "chat message talk");
    if (live) {
      action("act-settings", "Open settings", Settings, () => {
        settings();
      }, undefined, "services connections preferences ai");
      if (chatReady) {
        livePrompts.forEach((p, i) =>
          action(`act-live-${p.name}`, p.label, LIVE_ICONS[i] ?? MessageCircle, () => {
            send(p.text);
            return { focus: "chat" };
          }, undefined, `${p.name} ${p.text}`),
        );
      }
    } else {
      action("act-triage", "Triage inbox", Inbox, () => {
        send(prompts.triage);
        return { focus: "chat" };
      }, undefined, "mail email needs");
      action("act-running", "What's running", Activity, () => {
        send(prompts.running);
        return { focus: "chat" };
      }, undefined, "threads status code");
      if (finished.length > 0) {
        action("act-settle", "Settle finished threads", CheckCheck, () => {
          s().settleThreads(finished.map((t) => t.id));
        }, <span className="text-sm tabular-nums text-t3">{finished.length}</span>, "code done");
      }
      action("act-thread", "New thread", Plus, () => {
        s().setChatOpen(true);
        return { focus: "chat", text: prompts.thread };
      }, undefined, "start code");
    }
    action("act-subs", "Manage subscriptions", Gauge, () => ({
      focus: "none",
      then: () => s().setSubscriptionsOpen(true),
    }), undefined, "limits plans usage");

    // Everything open that is loaded; without a query only "needs" shows (capped below).
    for (const m of [...openMails(mails, "needs"), ...openMails(mails, "fyi")]) {
      out.push({
        id: `mail-${m.id}`,
        group: "mail",
        search: [m.from, m.address, m.subject, m.project, m.mailbox].filter(Boolean).join(" "),
        idle: m.bucket === "needs",
        render: <MailRow mail={m} />,
        run: () => {
          s().openMail(m.id);
          if (phone) s().setChatOpen(false);
        },
      });
    }

    const unsettled = threads
      .filter((t) => !t.settled)
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.updatedAt - a.updatedAt);
    for (const t of unsettled) {
      out.push({
        id: `thread-${t.id}`,
        group: "threads",
        search: `${t.title} ${t.project}`,
        render: (
          <>
            <ThreadStatus status={t.status} />
            <span className="min-w-0 flex-1 truncate">{t.title}</span>
            <span className="shrink-0 text-sm text-t3">{t.project}</span>
          </>
        ),
        run: () => {
          s().go("code");
          if (phone) s().setChatOpen(false);
        },
      });
    }
    return out;
  }, [mails, threads, phone, live, chatReady]);

  const q = query.trim();
  const visible = useMemo(() => {
    if (!q) {
      // Without a query keep the list short: top-level threads that want attention first.
      let threadCount = 0;
      let mailCount = 0;
      return entries.filter((e) =>
        e.group === "threads" ? threadCount++ < 5 : e.group === "mail" ? e.idle !== false && mailCount++ < MAIL_IDLE : true,
      );
    }
    let mailCount = 0;
    return entries.filter((e) => matches(e.search, q) && (e.group !== "mail" || mailCount++ < MAIL_MAX));
  }, [entries, q]);

  const ids = useMemo(() => [...visible.map((e) => e.id), ...(q && chatReady ? [ASK] : [])], [visible, q, chatReady]);

  // Keep the selection on the first result as the query changes.
  useEffect(() => {
    setValue(ids[0] ?? "");
    list.current?.scrollTo({ top: 0 });
  }, [q]);
  useEffect(() => {
    if (!ids.includes(value)) setValue(ids[0] ?? "");
  }, [ids, value]);

  // Remember what had focus at the moment the palette was asked to open, before cmdk's input steals it.
  const returnTo = useRef<HTMLElement | null>(
    open && document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  useEffect(
    () =>
      useStore.subscribe((state, prev) => {
        if (state.paletteOpen && !prev.paletteOpen) {
          const el = document.activeElement;
          returnTo.current = el instanceof HTMLElement && el !== document.body ? el : null;
        }
      }),
    [],
  );

  useEffect(() => {
    if (open) {
      setQuery("");
      after.current = { focus: "restore" };
    }
  }, [open]);

  const choose = (run: () => After | void) => {
    // Close first, then act, so the page changes underneath a palette that is already leaving.
    setOpen(false);
    after.current = run() ?? { focus: "restore" };
  };

  const askHermes = () =>
    choose(() => {
      send(q);
      return { focus: "chat" };
    });

  const onCloseAutoFocus = (e: Event) => {
    const a = after.current;
    after.current = { focus: "restore" };
    e.preventDefault();
    if (a.focus === "restore") {
      const el = returnTo.current;
      if (el?.isConnected) el.focus({ preventScroll: true });
      return;
    }
    if (a.focus === "chat") focusComposer(a.text !== undefined ? { text: a.text } : {});
    else a.then?.();
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-[2px]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: 0.16, ease: easeOut } }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
              />
            </Dialog.Overlay>
            <Dialog.Content
              asChild
              forceMount
              aria-describedby={undefined}
              onCloseAutoFocus={onCloseAutoFocus}
              onOpenAutoFocus={(e) => {
                // Let cmdk's input take focus itself (autoFocus below).
                e.preventDefault();
              }}
            >
              <motion.div
                data-palette
                initial={{ opacity: 0, scale: 0.97, y: phone ? -12 : -4 }}
                animate={{ opacity: 1, scale: 1, y: 0, transition: { ...spring.snappy, opacity: { duration: 0.12 } } }}
                exit={{ opacity: 0, scale: 0.985, transition: { duration: 0.11, ease: easeOut } }}
                className={cn(
                  "fixed z-[61] flex origin-top flex-col overflow-hidden bg-raise-2 shadow-pop outline-none",
                  phone
                    ? "inset-x-0 top-0 max-h-[85dvh] rounded-b-xl pt-[env(safe-area-inset-top)]"
                    : "inset-x-0 top-[14vh] mx-auto w-[640px] max-w-[calc(100vw-32px)] rounded-xl",
                )}
              >
                <Dialog.Title className="sr-only">Search and commands</Dialog.Title>
                <Command
                  label="Search and commands"
                  shouldFilter={false}
                  value={value}
                  onValueChange={setValue}
                  loop
                  className="flex min-h-0 flex-col"
                >
                  <div className="flex h-[52px] shrink-0 items-center gap-3 border-b border-line px-4 max-sm:h-14">
                    <Search size={16} strokeWidth={1.5} className="shrink-0 text-t3" aria-hidden />
                    <Command.Input
                      autoFocus
                      value={query}
                      onValueChange={setQuery}
                      placeholder="Search or ask Logios"
                      data-palette-input
                      className="h-full min-w-0 flex-1 bg-transparent text-lg text-t1 placeholder:text-t3 focus-visible:outline-none"
                    />
                    {phone && (
                      <Dialog.Close className="h-9 shrink-0 rounded-md px-2 text-base text-t2">Cancel</Dialog.Close>
                    )}
                  </div>
                  <Command.List
                    ref={list}
                    className="h-[var(--cmdk-list-height)] max-h-[min(440px,60dvh)] overflow-y-auto overscroll-contain transition-[height] duration-150 ease-out"
                  >
                    <div className="p-1.5">
                      {GROUPS.map(({ key, heading }) => {
                        const items = visible.filter((e) => e.group === key);
                        if (items.length === 0) return null;
                        return (
                          <Command.Group
                            key={key}
                            heading={heading}
                            className="[&+&]:mt-1.5 [&_[cmdk-group-heading]]:flex [&_[cmdk-group-heading]]:h-7 [&_[cmdk-group-heading]]:items-center [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-t3"
                          >
                            {items.map((e) => (
                              <Item key={e.id} id={e.id} selected={value === e.id} onSelect={() => choose(e.run)}>
                                {e.render}
                              </Item>
                            ))}
                          </Command.Group>
                        );
                      })}
                      {visible.length === 0 && (!q || !chatReady) && (
                        <p className="px-2.5 py-6 text-center text-sm text-t3">
                          No matching items
                        </p>
                      )}
                      {q && chatReady && (
                        <>
                          {visible.length > 0 && <div className="mx-1 my-1.5 h-px bg-line" aria-hidden />}
                          <Item id={ASK} selected={value === ASK} onSelect={askHermes} data-ask>
                            <Mark size={16} />
                            <span className="min-w-0 flex-1 truncate">
                              <span className="text-t2">Ask Logios: </span>
                              <span className="text-t1">“{q}”</span>
                            </span>
                            <Kbd>↵</Kbd>
                          </Item>
                        </>
                      )}
                    </div>
                  </Command.List>
                </Command>
                <footer className="flex h-10 shrink-0 items-center gap-4 border-t border-line px-4 text-xs text-t3 max-sm:hidden">
                  <span className="flex items-center gap-1.5">
                    <Kbd>↑</Kbd>
                    <Kbd>↓</Kbd>
                    navigate
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Kbd>↵</Kbd>
                    select
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Kbd>esc</Kbd>
                    close
                  </span>
                </footer>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

function Item({
  id,
  selected,
  onSelect,
  children,
  ...data
}: {
  id: string;
  selected: boolean;
  onSelect: () => void;
  children: React.ReactNode;
} & Record<`data-${string}`, boolean | string>) {
  return (
    <Command.Item
      value={id}
      onSelect={onSelect}
      data-palette-item={id}
      {...data}
      className="relative flex h-10 cursor-pointer select-none items-center gap-3 rounded-lg px-2.5 text-base text-t1 max-sm:h-11"
    >
      {selected && (
        <motion.span
          layoutId="palette-selection"
          className="absolute inset-0 rounded-lg bg-fill"
          transition={spring.snappy}
          aria-hidden
        />
      )}
      <span className="relative flex min-w-0 flex-1 items-center gap-3">{children}</span>
    </Command.Item>
  );
}

function MailRow({ mail }: { mail: Mail }) {
  return (
    <>
      <Avatar name={mail.from} square={mail.service} size={20} />
      <span className="min-w-0 flex-1 truncate">
        <span className="text-t1">{mail.from}</span>
        <span className="ml-2 text-t3">{mail.subject}</span>
      </span>
      {mail.tag ? (
        <span className={cn("shrink-0 text-sm tabular-nums", mail.tag.tone === "warn" ? "text-warn" : "text-t3")}>
          {mail.tag.label}
        </span>
      ) : mail.project ? (
        <span className="shrink-0 text-sm text-t3">{mail.project}</span>
      ) : null}
    </>
  );
}
