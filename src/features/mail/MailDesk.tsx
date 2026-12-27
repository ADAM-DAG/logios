import { InboxGroups, groupKey, type InboxGroup } from "./InboxGroups";
import { MailEditor, Recipients, recipientsOK, upload } from "./MailEditor";
import { Body, replyOthers, type MailContent } from "./MailContent";
import type { JSONContent } from "@tiptap/react";
import { Fragment, useState, useEffect, useRef, type ReactNode } from "react";
import {
  ArrowLeft,
  MessageCircle,
  SlidersHorizontal,
  ArrowUpRight,
  Check,
  ChevronDown,
  Inbox,
  Mail,
  Paperclip,
  PenLine,
  RefreshCw,
  Reply,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Avatar, Button, Card, Sheet, Segmented, IconButton } from "@/ui";
import { usePhone } from "@/lib/media";
import { settings } from "@/lib/services";
import { useStore } from "@/lib/store";
import { json, post } from "@/lib/api";
import { focusComposer } from "@/features/chat/bus";
import { History } from "./History";
import type { AI } from "@/app/Models";
import type { Mailbox } from "@/app/MailboxSettings";

type Box = Mailbox & {
  canAutomate?: boolean;
  canDraft?: boolean;
  auto: boolean;
  last?: string;
  cursor?: unknown;
};
type Row = MailContent & {
  id: string;
  account: string;
  mailbox: string;
  from: string;
  address: string;
  subject: string;
  body: string;
  receivedAt: number;
  bucket: "fyi" | "needs";
  state: string;
  unread: boolean;
  messageId?: string;
  uid: number;
  sent?: boolean;
  folder?: string;
  gmailId?: string;
  validity: number;
};
export type Draft = MailContent & {
  doc?: JSONContent;
  formatting?: string;
  id?: string;
  account: string;
  mailbox?: string;
  to: string;
  subject: string;
  text: string;
  base?: string;
  at?: number;
  kind: "new" | "reply";
  by?: string;
  replyTo?: string;
  messageId?: string;
};
type Workspace = {
  boxes: Box[];
  groups?: InboxGroup[];
  rows: Row[];
  drafts: Draft[];
  sent: Draft[];
  mac: boolean;
  route: string;
};
type Folder =
  | "All mail"
  | "Archive"
  | "Inbox"
  | "Drafts"
  | "Sent"
  | "Done"
  | "Focus"
  | "History";
const field =
  "min-w-0 w-full bg-bg border border-line rounded-lg px-3 py-2 text-base text-t1";
const date = (time: number) =>
  time
    ? new Date(time).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
const subject = (s: string) => (/^re:/i.test(s) ? s : "Re: " + s);
// Match the iOS list, including preview padding inserted by newsletters.
const oneLine = (s: string) =>
  s.replace(/[\s\u034F\u00AD\u200B-\u200F\u2060\uFEFF\u180E]+/g, " ").trim();

function mailDay(at: number, today: Date) {
  const cutoff = new Date(today);
  cutoff.setHours(0, 0, 0, 0);
  if (at >= cutoff.getTime()) return "Today";
  cutoff.setDate(cutoff.getDate() - 1);
  if (at >= cutoff.getTime()) return "Yesterday";
  cutoff.setDate(cutoff.getDate() - 5);
  return at >= cutoff.getTime() ? "Last 7 days" : "Older";
}

const messageTime = (at: number, day: string) =>
  !at ? "" : day === "Today" || day === "Yesterday"
    ? new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    : new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const request = (account = "", folder = "", offset = 0) =>
  json<Workspace>(
    "/api/mail/workspace?" +
      new URLSearchParams({ account, folder, offset: String(offset) }),
  );

async function approve(
  action: "send" | "discard" | "trash",
  item: Draft | Row,
) {
  const payload =
    "address" in item
      ? {
          action,
          id: item.id,
          mailbox: item.mailbox,
          account: item.account,
          subject: item.subject,
          to: item.address,
          uid: item.uid,
          gmailId: item.gmailId,
          validity: item.validity,
        }
      : {
          action,
          id: item.id,
          base: item.base,
          kind: item.kind,
          account: item.account,
          mailbox: item.mailbox,
          to: item.to,
          cc: item.cc,
          bcc: item.bcc,
          subject: item.subject,
          text: item.text,
          files: item.files,
          formatting: item.formatting,
        };
  const consent = window.prompt("Logios Mail", JSON.stringify(payload));
  if (!consent) return false;
  await post("/api/mail/approve", JSON.parse(consent));
  return true;
}

export function MailDesk({
  history,
  focus,
}: {
  history: boolean;
  focus: ReactNode;
}) {
  const phone = usePhone();
  const model = useStore((s) => s.overview?.mailModel);
  const target = useStore((s) => s.selectedMailId);
  const review = useStore((s) => s.reviewDraftId);
  const hermes = useStore(
    (s) => s.overview?.chatRoute?.split(":")[0] === "hermes",
  );
  const [data, set] = useState<Workspace>();
  const [filter, choose] = useState("");
  const [folder, select] = useState<Folder>("Inbox");
  const [query, search] = useState("");
  const searchField = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (!event.metaKey || event.key.toLowerCase() !== "f" || !searchField.current ||
        event.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      searchField.current.select();
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);
  const [priority, prioritize] = useState("needs");
  const [category, sort] = useState("All");
  const [selected, pick] = useState(target);
  const [reading, read] = useState(useStore.getState().readerOpen);
  const [draft, compose] = useState<Draft>();
  const [ai, assistant] = useState(false);
  const [error, warn] = useState("");
  const [loading, wait] = useState(false);
  const [extra, extend] = useState<Row[]>([]);
  const [cursors, position] = useState<Record<string, unknown>>();
  const [term, find] = useState("");
  const [gaps, setGaps] = useState<string[]>([]);
  const pending = useRef<AbortController | null>(null);
  function clearSearch() {
    pending.current?.abort();
    pending.current = null;
    position(undefined);
    setGaps([]);
    extend([]);
    find("");
    wait(false);
  }
  const generation = useRef(0);
  const toast = useStore((s) => s.toast);
  async function reload() {
    const n = ++generation.current;
    try {
      const result = await request();
      if (generation.current === n) {
        set(result);
        warn("");
      }
    } catch (e) {
      if (generation.current === n) warn((e as Error).message);
    }
  }
  useEffect(() => {
    void reload();
    function statusChanged(event: Event) {
      const { ids, state } = (event as CustomEvent<{ ids: string[]; state: string }>).detail;
      const changed = new Set(ids);
      const update = (rows: Row[]) => rows.map((row) =>
        changed.has(row.id) ? { ...row, state } : row,
      );
      // History and older pages are outside the current workspace response.
      extend(update);
      set((current) => current && { ...current, rows: update(current.rows) });
      void reload();
    }
    window.addEventListener("logios:mail-status", statusChanged);
    const timer = setInterval(() => void reload(), 60000);
    return () => {
      pending.current?.abort();
      generation.current++;
      window.removeEventListener("logios:mail-status", statusChanged);
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (target && useStore.getState().readerOpen) {
      reset("Inbox", "");
      prioritize("All");
      pick(target);
      read(true);
    }
  }, [target]);
  useEffect(() => {
    if (!review) return;
    let cancelled = false;
    request()
      .then((result) => {
        if (cancelled) return;
        set(result);
        const saved = result.drafts.find((d) => d.id === review);
        if (saved) {
          reset("Drafts", "");
          pick(review);
          read(true);
          compose({
            ...saved,
            subject:
              saved.kind === "reply" ? subject(saved.subject) : saved.subject,
          });
        } else toast("This draft is no longer available.");
      })
      .catch(() => {
        if (!cancelled) toast("Couldn’t load the draft. Try again.");
      })
      .finally(() => {
        if (!cancelled) useStore.setState({ reviewDraftId: undefined });
      });
    return () => {
      cancelled = true;
    };
  }, [review]);
  function reset(f: Folder, box = filter) {
    list.current?.scrollTo(0, 0);
    select(f);
    choose(box);
    pick(null);
    read(false);
    search("");
    sort("All");
    clearSearch();
  }
  async function run(op: () => Promise<void>) {
    wait(true);
    warn("");
    try {
      await op();
      await reload();
      void useStore.getState().refresh();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const boxes = data?.boxes ?? [];
  const drafts = data?.drafts ?? [];
  const group = data?.groups?.find(g => groupKey(g) === filter);
  const matches = (a: string) => group ? group.accounts.includes(a) : !filter || filter === a;
  const box = boxes.find(b => matches(b.id));
  function newMessage() {
    if (box) compose({ kind: "new", account: box.id, to: "", subject: "", text: "" });
  }
  const shortcut = useStore(s => s.mailAction);
  useEffect(() => {
    if (!shortcut || !data || useStore.getState().mailAction !== shortcut) return;
    useStore.setState({ mailAction: undefined });
    if (shortcut === "drafts") reset("Drafts", "");
    if (shortcut === "automation") assistant(true);
    if (shortcut === "compose") {
      if (box) newMessage();
      else toast("Connect an inbox to compose mail.");
    }
  }, [shortcut, data]);
  const globalView = folder === "History" || folder === "Focus";
  const switchInbox = (key: string) => reset(globalView ? "Inbox" : folder, key);
  useEffect(() => {
    if (data && filter && !box) reset("Inbox", "");
  }, [data, filter, !!box]);
  const isSent = folder === "Sent";
  const provider = ["All mail", "Archive"].includes(folder) || !!term;
  const showDrafts = folder === "Drafts";
  const local = (showDrafts ? drafts : isSent ? (data?.sent ?? []) : []).filter(
    (d) => matches(d.account),
  );
  const rows =
    isSent || showDrafts || provider
      ? []
      : (data?.rows ?? []).filter((m) => matches(m.account));
  const today = new Date();
  const draftIds = new Set(drafts.map((d) => d.id));
  const filtered = [
    ...rows,
    ...extra.filter((m) => matches(m.account) && !rows.some((r) => r.id === m.id)),
  ]
    .filter(
      (m) =>
        (isSent ||
          provider ||
          (folder === "Done" ? m.state !== "open" : m.state === "open")) &&
        (isSent || category === "All" ||
          (category === "unread" && m.unread) ||
          (category === "files" && !!m.files?.length) ||
          (category === "draft" && draftIds.has(m.id))),
    );
  const showPriority = folder === "Inbox" && !query;
  const needs = filtered.filter(m => m.bucket === "needs").length;
  const items = filtered
    .filter(m => !showPriority || priority === "All" || m.bucket === priority)
    .map((m) => ({
      id: m.id,
      account: m.account,
      from: m.from,
      address: m.address,
      title: m.subject,
      body: m.body,
      at: m.receivedAt,
      row: m,
      draft: undefined as Draft | undefined,
    }));
  const all = [
    ...items,
    ...local.map((d) => ({
      id: d.id!,
      account: d.account,
      from: d.to || "No recipient",
      address: d.to,
      title: d.subject,
      body: d.text,
      at: d.at!,
      row: undefined,
      draft: d,
    })),
  ]
    .filter(
      (m) =>
        (term && m.row) ||
        [
          m.title,
          m.from,
          m.address,
          m.body,
          m.account,
          boxes.find((b) => b.id === m.account)?.label,
          m.row?.mailbox,
          m.row?.to,
          m.draft?.cc,
          m.draft?.bcc,
          m.row?.cc,
          ...((m.row ?? m.draft)?.files ?? []).map((f) => f.name),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => b.at - a.at);
  const active = all.find((m) => m.id === selected) ?? all[0];
  const row = active?.row;
  const others = row ? replyOthers(row) : "";
  const saved = showDrafts
    ? active?.draft
    : drafts.find((d) => d.id === row?.id);
  const tabs: Folder[] = [
    "Inbox",
    "All mail",
    "Archive",
    "Drafts",
    "Sent",
    "Done",
    "Focus",
    ...(history ? ["History" as const] : []),
  ];
  const initial = Object.fromEntries(
    boxes.filter((b) => matches(b.id) && b.cursor).map((b) => [b.id, b.cursor]),
  );
  const canPage =
    !showDrafts &&
    (cursors
      ? !!Object.keys(cursors).length
      : isSent || provider || !!Object.keys(initial).length);
  async function older(newTerm?: string) {
    if (!box || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const queryText = newTerm ?? term;
    const firstPage = group ? Object.fromEntries(group.accounts.map(id => [id, null])) : undefined;
    const scope = isSent
      ? "sent"
      : folder === "Archive"
        ? "archive"
        : queryText || folder === "All mail"
          ? "all"
          : "inbox";
    wait(true);
    warn("");
    try {
      const result = await json<{
        rows: Row[];
        cursors: Record<string, unknown>;
        gaps: string[];
      }>("/api/mail/search", {
        method: "POST",
        signal: controller.signal,
        body: JSON.stringify({
          account: group ? "" : filter,
          folder: scope,
          term: queryText,
          cursors:
            newTerm !== undefined
              ? firstPage
              : (cursors ?? (scope === "inbox" ? initial : firstPage)),
        }),
      });
      if (controller.signal.aborted) return;
      find(queryText);
      position(result.cursors);
      setGaps((prev) => [
        ...new Set([
          ...(newTerm === undefined
            ? prev.filter((g) => g.includes(" · "))
            : []),
          ...result.gaps,
        ]),
      ]);
      if (newTerm !== undefined) {
        pick(null);
        read(false);
        sort("All");
      }
      extend((prev) =>
        Array.from(
          new Map(
            [...(newTerm === undefined ? prev : []), ...result.rows].map(
              (m) => [m.id, m],
            ),
          ).values(),
        ),
      );
    } catch (e) {
      if (!controller.signal.aborted) warn((e as Error).message);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        wait(false);
      }
    }
  }
  useEffect(() => {
    if (
      box &&
      ["All mail", "Archive", "Sent"].includes(folder) &&
      !cursors &&
      !loading &&
      !error
    )
      void older();
  }, [folder, filter, !!box, cursors, loading, error]);
  const action = (path: string, body: object) =>
    run(async () => {
      await post("/api/mail/" + path, body);
      clearSearch();
      read(false);
    });
  return (
    <div className="absolute inset-0 flex flex-col min-w-0">
      <header className="flex items-center gap-2 p-3 border-b border-line flex-wrap">
        <Button
          size="md"
          variant="solid"
          aria-label="Compose"
          disabled={!box}
          className="max-sm:px-2"
          onClick={newMessage}
        >
          <PenLine size={15} />
          <span className="hidden sm:inline">Compose</span>
        </Button>
        <label className={data?.groups?.length ? "relative flex-1 min-w-24 max-w-48" : "relative flex-1 min-w-20 max-w-60"}>
          <select
            aria-label="Mailbox"
            className="appearance-none w-full truncate bg-card border border-line rounded-lg py-1.5 pl-3 pr-7 text-sm"
            disabled={loading}
            value={data?.groups?.length && (group || !filter) ? "addresses" : filter}
            onChange={(e) =>
              e.target.value === "add"
                ? settings("mail")
                : switchInbox(e.target.value)
            }
          >
            {!!data?.groups?.length && <option value="addresses" disabled>By address</option>}
            <option value="">All inboxes</option>
            {!!data?.groups?.length && <optgroup label="Groups">
              {data.groups.map(g => <option key={g.id} value={groupKey(g)}>{g.name}</option>)}
            </optgroup>}
            <optgroup label="Addresses">
            {boxes.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label === b.user ? b.label : b.label + " · " + b.user} {b.online ? "" : "· Offline"}
              </option>
            ))}
            </optgroup>
            <option value="add">Add or edit inboxes…</option>
          </select>
          <ChevronDown
            size={14}
            className="absolute top-2.5 right-2 pointer-events-none text-t2"
          />
        </label>
        {data?.groups && !!boxes.length && !globalView && (
          <InboxGroups groups={data.groups} boxes={boxes} filter={filter} select={switchInbox}
            saved={(groups, key) => {
              generation.current++;
              set(current => current && {...current, groups});
              switchInbox(key);
            }}/>
        )}
        <div className="flex gap-1 items-center ml-auto">
          <Button
            size="md"
            className="max-lg:px-2"
            onClick={() => {
              useStore.setState({ chatOpen: true, model: "" });
              requestAnimationFrame(() => focusComposer());
            }}
          >
            <MessageCircle size={15} />
            <span className="max-lg:sr-only">{hermes ? "Ask Hermes" : "Ask about mail"}</span>
          </Button>
          <IconButton label="Inbox automation" onClick={() => assistant(true)}>
            <SlidersHorizontal
              size={15}
              className={boxes.some((b) => b.auto) ? "text-ok" : undefined}
            />
          </IconButton>
          <IconButton
            label="Refresh mail"
            disabled={loading}
            onClick={() =>
              void run(async () => {
                clearSearch();
                await json("/api/mail/workspace?fresh=1");
              })
            }
          >
            <RefreshCw size={15} />
          </IconButton>
        </div>
      </header>
      <nav
        aria-label="Mail folders"
        className="px-3 flex gap-1 py-2 border-b border-line overflow-x-auto no-scrollbar shrink-0"
      >
        {tabs.map((t) => (
          <Button
            disabled={loading}
            key={t}
            variant={t === folder ? "soft" : "ghost"}
            size="md"
            aria-pressed={t === folder}
            onClick={() => reset(t, t === "Focus" || t === "History" ? "" : filter)}
          >
            {t}
            {t === "Drafts" &&
              drafts.filter((d) => matches(d.account)).length > 0 && (
                <span className="text-t2">
                  {drafts.filter((d) => matches(d.account)).length}
                </span>
              )}
          </Button>
        ))}
      </nav>
      {error && (
        <p role="alert" className="text-warn px-4 py-2">
          {error}
        </p>
      )}
      {folder === "History" || folder === "Focus" ? (
        <div className="relative flex-1 min-h-0">
          {folder === "History" ? <History /> : focus}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex">
          {(!phone || !reading || !active) && (
            <aside className="min-w-0 max-sm:w-full sm:w-[34%] sm:min-w-[264px] sm:max-w-[390px] border-r border-line flex flex-col">
              {showPriority && (
                <Segmented size="sm" className="mx-3 mt-3 overflow-x-auto shrink-0 whitespace-nowrap [&>button]:flex-1 [&>button]:px-1"
                  value={priority} onChange={value => {
                    prioritize(value);
                    pick(null);
                    read(false);
                    list.current?.scrollTo(0, 0);
                  }}
                  items={[
                    {value: "needs", label: "Needs you", count: needs},
                    {value: "fyi", label: "FYI", count: filtered.length - needs},
                    {value: "All", label: "All", count: filtered.length},
                  ]}/>
              )}
              <div className="flex items-center gap-2 p-3 border-b border-line">
                <Search size={16} className="text-t2 shrink-0" />
                <input
                  type="search"
                  aria-label="Search mail"
                  ref={searchField}
                  aria-keyshortcuts="Meta+f"
                  placeholder={showDrafts ? "Search drafts" : "Search mail"}
                  value={query}
                  onChange={(e) => {
                    if (term || pending.current) clearSearch();
                    sort("All");
                    search(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (!showDrafts && e.key === "Enter" && query.trim())
                      void older(query.trim());
                  }}
                  className="text-sm min-w-0 flex-1 bg-transparent outline-none"
                />
                {folder === "Inbox" && !query && (
                  <select
                    aria-label="Priority"
                    value={category}
                    onChange={(e) => {
                      pick(null);
                      read(false);
                      sort(e.target.value);
                      list.current?.scrollTo(0, 0);
                    }}
                    className="text-xs bg-card rounded-md py-1 px-2"
                  >
                    <option value="All">Filter</option>
                    <option value="unread">Unread</option>
                    <option value="files">With files</option>
                    <option value="draft">With draft</option>
                  </select>
                )}
              </div>
              {query.trim() && !showDrafts && !term && !pending.current && (
                <button
                  className="text-sm text-left px-4 py-3 bg-card hover:bg-card-hover"
                  onClick={() => void older(query.trim())}
                >
                  Search{" "}
                  {isSent || folder === "Archive" ? folder : "all folders"} ↵
                </button>
              )}
              {pending.current && (
                <div
                  role="status"
                  className="flex items-center justify-between p-3 text-t2 text-sm"
                >
                  Searching…
                  <Button
                    onClick={() => {
                      pending.current?.abort();
                      warn("Search stopped.");
                    }}
                  >
                    Stop
                  </Button>
                </div>
              )}
              {cursors && !loading && (
                <div className="px-4 py-2 text-xs text-t2 border-b border-line">
                  {all.length} shown ·{" "}
                  {canPage
                    ? "More available"
                    : gaps.length
                      ? "Incomplete"
                      : "End of results"}
                  {gaps.map((gap, i) => (
                    <p key={i} className="text-warn break-all">
                      {gap} unavailable
                    </p>
                  ))}
                </div>
              )}
              <div
                ref={list}
                className="overflow-y-auto flex-1 p-2"
                onKeyDown={(e) => {
                  if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
                  const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("[data-message]"));
                  const index = buttons.indexOf(e.target as HTMLButtonElement);
                  if (index < 0) return;
                  e.preventDefault();
                  const next = buttons[index + (e.key === "ArrowDown" ? 1 : -1)];
                  next?.focus();
                  if (!phone) next?.click();
                }}
              >
                {boxes
                  .filter((b) => matches(b.id) && !b.online)
                  .map((b) => (
                    <button
                      key={b.id}
                      className="text-warn text-sm text-left break-all p-2"
                      onClick={() => settings("mail")}
                    >
                      {b.label} is offline. Check connection ↗
                    </button>
                  ))}
                {all.map((item, index) => {
                  const day = mailDay(item.at, today);
                  const files = (item.row ?? item.draft)?.files;
                  const name = item.from || item.address;
                  return (
                    <Fragment key={item.id}>
                      {(!index || mailDay(all[index - 1].at, today) !== day) && (
                        <h3 className="px-3 py-2 text-xs font-medium text-t2">{day}</h3>
                      )}
                      <button
                        data-message=""
                        onClick={() => {
                          pick(item.id);
                          read(true);
                        }}
                        aria-pressed={active?.id === item.id && !phone}
                        className="w-full text-left px-2.5 py-3 rounded-xl hover:bg-card-hover aria-pressed:bg-fill-2 flex gap-2.5"
                      >
                        <Avatar name={name} size={32} className="mt-0.5" />
                        <span className="min-w-0 flex-1 grid gap-0.5">
                          <span className="flex items-center gap-1.5 min-w-0">
                            {item.row?.unread && (
                              <span aria-label="Unread" className="size-1.5 shrink-0 rounded-full bg-t1" />
                            )}
                            <span className="truncate font-semibold flex-1">{name}</span>
                            {!!files?.length && <Paperclip aria-label="Attachments" size={13} className="text-t2" />}
                            <span className="text-xs tabular-nums text-t2">{messageTime(item.at, day)}</span>
                          </span>
                          <span className="truncate">{item.title || "(no subject)"}</span>
                          <span className="text-t2 text-sm line-clamp-2 break-words">{oneLine(item.body)}</span>
                          <span className="text-xs text-t2 flex gap-2 items-center min-w-0 mt-1">
                            <span className="truncate">
                              {boxes.find((b) => b.id === item.account)?.label}
                              {provider && item.row && " · " + item.row.folder}
                            </span>
                            {item.row && !item.row.sent && !isSent && (
                              <span className="ml-auto shrink-0">
                                {item.row.bucket === "needs" ? "Needs you" : "FYI"}
                              </span>
                            )}
                            {item.draft?.by === "ai" && (
                              <span className="flex gap-1 items-center"><Sparkles size={12} /> AI</span>
                            )}
                            {!showDrafts && draftIds.has(item.id) && <span className="text-warn">Draft</span>}
                          </span>
                        </span>
                      </button>
                    </Fragment>
                  );
                })}
                {!all.length && !loading && (
                  <p className="p-5 text-t2 text-sm">
                    {data
                      ? query
                        ? term
                          ? "No matches on this page."
                          : "No local matches. Search the provider above."
                        : isSent
                          ? "No messages sent from Logios yet."
                          : category !== "All"
                            ? "No matches in loaded mail. Try All or load older messages."
                            : showPriority && priority === "needs"
                              ? "You’re caught up." + (filtered.length ? " See FYI for updates." : "")
                              : "No messages here."
                      : "Loading mail…"}
                  </p>
                )}
                {canPage && !loading && (
                  <Button
                    className="w-full my-2"
                    size="md"
                    onClick={() => void older()}
                  >
                    {error || gaps.length ? "Retry search" : "Load older mail"}
                  </Button>
                )}
              </div>
            </aside>
          )}
          {(!phone || reading) && active && (
            <article
              key={active.id}
              className="flex-1 min-w-0 overflow-y-auto p-5 sm:p-8"
            >
              <div className="mx-auto max-w-[740px]">
                <div className="flex gap-2 items-center flex-wrap mb-6">
                  {phone && (
                    <IconButton
                      label="Back to messages"
                      onClick={() => read(false)}
                    >
                      <ArrowLeft size={17} />
                    </IconButton>
                  )}
                  <span className="text-sm text-t2 break-all mr-auto">
                    {boxes.find((b) => b.id === active.account)?.user}
                  </span>
                  {row && !row.sent && !isSent && (
                    <>
                      <Button
                        disabled={loading}
                        onClick={() =>
                          void action("label", {
                            id: row.id,
                            label: row.bucket === "needs" ? "fyi" : "needs",
                          })
                        }
                      >
                        {row.bucket === "needs" ? "Move to FYI" : "Needs you"}
                      </Button>
                      <Button
                        disabled={loading}
                        onClick={() =>
                          void action("status", {
                            ids: [row.id],
                            status: row.state !== "open" ? "open" : "done",
                          })
                        }
                      >
                        <Check size={14} />
                        {row.state !== "open" ? "Reopen" : "Done"}
                      </Button>
                      {data?.mac &&
                        (row.gmailId ||
                          row.folder?.toUpperCase() === "INBOX") &&
                        (!row.gmailId ||
                          boxes.find((b) => b.id === row.account)?.sending) && (
                          <IconButton
                            label="Move to Trash"
                            disabled={loading}
                            onClick={() =>
                              void run(async () => {
                                if (await approve("trash", row)) {
                                  clearSearch();
                                  read(false);
                                  toast("Moved to Trash");
                                }
                              })
                            }
                          >
                            <Trash2 size={16} />
                          </IconButton>
                        )}
                    </>
                  )}
                </div>
                <h1 className="text-2xl font-semibold tracking-tight break-words mb-4">
                  {active.title || "(no subject)"}
                </h1>
                <div className="flex items-center gap-3 mb-5">
                  <Avatar name={active.from || active.address} size={40} />
                  <div className="min-w-0">
                    <p className="font-semibold break-all">
                      {isSent || row?.sent || showDrafts ? "To · " : ""}
                      {active.from || active.address}
                    </p>
                    <p className="text-sm text-t2 break-all">
                      {active.from && active.address !== active.from &&
                        active.address + (active.at ? " · " : "")}
                      {date(active.at)}
                    </p>
                  </div>
                </div>
                <Body
                  item={row ?? active.draft!}
                  plain={active.body}
                  source={
                    row
                      ? "/api/mail/content/" +
                        row.account +
                        "/" +
                        row.id +
                        "?" +
                        new URLSearchParams({
                          uid: String(row.uid),
                          gmailId: row.gmailId ?? "",
                          validity: String(row.validity),
                          folder: isSent || row.sent ? "sent" : "inbox",
                          nameSpace: row.folder ?? "",
                        })
                      : undefined
                  }
                />
                {!isSent && !row?.sent && (
                  <div className="mt-8 border-t border-line pt-5 flex flex-wrap gap-2">
                    {saved ? (
                      <Button
                        size="md"
                        variant="solid"
                        onClick={() =>
                          compose({
                            ...saved,
                            subject:
                              saved.kind === "reply" && saved.by !== "app"
                                ? subject(saved.subject)
                                : saved.subject,
                          })
                        }
                      >
                        <PenLine size={15} />
                        Open draft
                      </Button>
                    ) : (
                      row && (
                        <>
                          <Button
                            size="md"
                            variant="solid"
                            onClick={() =>
                              compose({
                                kind: "reply",
                                account: row.account,
                                to: row.reply || row.address,
                                subject: subject(row.subject),
                                replyTo: row.id,
                                messageId: row.messageId,
                                text: "",
                              })
                            }
                          >
                            <Reply size={15} />
                            Reply
                          </Button>
                          {others && (
                            <Button
                              size="md"
                              onClick={() =>
                                compose({
                                  kind: "reply",
                                  account: row.account,
                                  to: row.reply || row.address,
                                  cc: others,
                                  subject: subject(row.subject),
                                  replyTo: row.id,
                                  messageId: row.messageId,
                                  text: "",
                                })
                              }
                            >
                              Reply all
                            </Button>
                          )}
                          {model &&
                            boxes.find((b) => b.id === row.account)
                              ?.canDraft !== false &&
                            rows.some((r) => r.id === row.id) && (
                              <Button
                                size="md"
                                disabled={loading}
                                onClick={() =>
                                  void run(async () => {
                                    const result = await post<{
                                      draft: string;
                                    }>("/api/mail/" + row.id + "/write", {});
                                    compose({
                                      kind: "reply",
                                      account: row.account,
                                      to: row.reply || row.address,
                                      subject: subject(row.subject),
                                      replyTo: row.id,
                                      messageId: row.messageId,
                                      text: result.draft,
                                    });
                                  })
                                }
                              >
                                <Sparkles size={15} />
                                {loading
                                  ? "Working…"
                                  : model.startsWith("Hermes")
                                    ? "Draft with Hermes"
                                    : "Draft reply"}
                              </Button>
                            )}
                        </>
                      )
                    )}
                  </div>
                )}
              </div>
            </article>
          )}
          {!phone && !active && (
            <div className="flex-1 grid place-content-center text-t2 gap-3 justify-items-center">
              <Inbox size={32} strokeWidth={1.3} />
              {folder}
            </div>
          )}
        </div>
      )}
      {draft && data && (
        <Composer
          initial={draft}
          data={data}
          close={() => {
            compose(undefined);
            void reload();
          }}
        />
      )}
      {ai && data && (
        <Actions
          data={data}
          model={model}
          initial={box?.id}
          close={() => assistant(false)}
          refresh={reload}
          drafts={() => {
            assistant(false);
            reset("Drafts", "");
          }}
        />
      )}
    </div>
  );
}

function Composer({
  initial,
  data,
  close,
}: {
  initial: Draft;
  data: Workspace;
  close: () => void;
}) {
  const [saved, remember] = useState(initial);
  const [d, edit] = useState(initial);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const box = data.boxes.find((b) => b.id === d.account);
  const toast = useStore((s) => s.toast);
  const dirty = d !== saved;
  function dismiss() {
    if (!busy && (!dirty || confirm("Close without saving your changes?")))
      close();
  }
  async function finish(action: "send" | "discard" | "save") {
    wait(true);
    warn("");
    try {
      let current = saved;
      if (action !== "discard" && (!saved.id || dirty || action === "send")) {
        const result = await post<{ draft: Draft }>("/api/mail/compose", {
          id: d.id,
          account: d.account,
          base: d.base,
          to: d.to,
          cc: d.cc,
          bcc: d.bcc,
          replyTo: d.replyTo,
          messageId: d.messageId,
          subject: d.subject,
          doc: d.doc,
          text: d.text,
          files: await Promise.all((d.files ?? []).map(upload)),
        });
        current = result.draft;
        remember(current);
        edit(current);
      }
      if (action !== "save" && !(await approve(action, current))) return;
      toast(
        action === "save"
          ? "Draft saved in Logios"
          : action === "send"
            ? "Message sent"
            : "Draft discarded",
      );
      close();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <Sheet
      open
      width={610}
      title={d.kind === "reply" ? "Reply" : "Compose"}
      onOpenChange={(v) => {
        if (!v) dismiss();
      }}
      footer={
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            size="md"
            variant="solid"
            disabled={
              busy ||
              !data.mac ||
              !box?.sending ||
              (!d.text.trim() && !d.files?.length) ||
              !recipientsOK(d)
            }
            onClick={() => void finish("send")}
          >
            <ArrowUpRight size={16} />
            Review & send
          </Button>
          <Button
            size="md"
            disabled={
              busy ||
              (!d.text.trim() &&
                !d.subject &&
                !d.to &&
                !d.files?.length &&
                !d.cc &&
                !d.bcc)
            }
            onClick={() => void finish("save")}
          >
            Save draft
          </Button>
          {saved.id && data.mac && (
            <IconButton
              className="ml-auto"
              disabled={busy}
              label="Discard draft"
              onClick={() => void finish("discard")}
            >
              <Trash2 size={16} />
            </IconButton>
          )}
        </div>
      }
    >
      <div className="px-5 pt-1 pb-5 min-w-0">
        <label className="flex items-center gap-2 min-h-11 border-b border-line">
          <span className="text-sm text-t2 w-11">From</span>
          <select
            className="min-w-0 truncate py-2 text-base"
            disabled={busy || !!d.id || !!d.replyTo}
            value={d.account}
            onChange={(e) => edit({ ...d, account: e.target.value })}
          >
            {data.boxes.map((b) => (
              <option key={b.id} value={b.id}>
                {b.user}
              </option>
            ))}
          </select>
        </label>
        <Recipients d={d} edit={edit} disabled={busy} />
        <input
          aria-label="Subject"
          placeholder="Subject"
          className="min-w-0 w-full py-3 text-lg font-medium outline-none border-b border-line"
          disabled={busy}
          value={d.subject}
          onChange={(e) => edit({ ...d, subject: e.target.value })}
        />
        <MailEditor
          d={d}
          busy={busy}
          edit={(patch) => edit((prev) => ({ ...prev, ...patch }))}
          warn={warn}
        />
        <div className="mt-4 grid gap-2">
          {(d.to || d.cc || d.bcc) && !recipientsOK(d) && (
            <p className="text-warn text-sm">
              Check for invalid or duplicate addresses. Use up to 50 recipients.
            </p>
          )}
          {!box?.sending ? (
            <button
              className="text-sm text-left text-warn"
              onClick={() => settings("mail")}
            >
              Set up outgoing mail for this inbox in Settings ↗
            </button>
          ) : !data.mac ? (
            <p className="text-sm text-t2">
              Open this dashboard in Logios for Mac to send or discard drafts.
            </p>
          ) : (
            <p className="text-sm text-t2 flex gap-2">
              <ShieldCheck size={17} />
              Your Mac will ask for approval before sending.
            </p>
          )}
          {error && (
            <p role="alert" className="text-warn">
              {error}
            </p>
          )}
        </div>{" "}
      </div>
    </Sheet>
  );
}

function Actions({
  data,
  model,
  initial,
  close,
  refresh,
  drafts,
}: {
  data: Workspace;
  model?: string | null;
  initial?: string;
  close: () => void;
  refresh: () => Promise<void>;
  drafts: () => void;
}) {
  const [id, set] = useState(initial);
  const [busy, wait] = useState(false);
  const [feedback, tell] = useState("");
  const [error, warn] = useState("");
  const box = data.boxes.find((b) => b.id === id);
  const [ai, setAI] = useState<AI>();
  useEffect(() => {
    if (model || (data.route && data.route !== "off")) return;
    let active = true;
    json<AI>("/api/chat/models")
      .then((value) => {
        if (active) setAI(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [model, data.route]);
  const chat =
    !model && (!data.route || data.route === "off") && ai?.routes.mail === "off"
      ? ai.models.find(
          (m) =>
            m.id === ai.routes.chat && !(ai.needsStarter && m.id === "hermes"),
        )
      : undefined;
  async function useChatModel() {
    if (
      !chat ||
      (chat.id.split(":")[0] === "hermes" &&
        !ai?.bundledHermes &&
        !confirm(
          "External Hermes tools can act outside Logios. Have you disabled tools on this API profile?",
        ))
    )
      return;
    wait(true);
    warn("");
    try {
      await json("/api/models/setup", {
        method: "PUT",
        body: JSON.stringify({ id: chat.id, mail: true }),
      });
      await Promise.all([refresh(), useStore.getState().refresh()]);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function perform(action: "run" | "enable" | "stop") {
    if (
      action === "enable" &&
      !confirm(
        "Automatically send new email excerpts from " +
          box?.user +
          " to " +
          model +
          " for sorting and drafts? Provider usage and fees may apply.",
      )
    )
      return;
    wait(true);
    warn("");
    tell("");
    try {
      const result = await post<{
        processed: number;
        drafts: number;
        more?: boolean;
      }>("/api/mail/assistant", { action, account: id, route: data.route });
      tell(
        action === "run"
          ? result.processed
            ? result.processed +
              " sorted · " +
              result.drafts +
              " drafts saved" +
              (result.more ? " · More available" : "")
            : result.more
              ? "More mail is available. Continue in Ask."
              : "No unprocessed messages left."
          : action === "stop"
            ? "Automatic processing stopped."
            : "Watching for new mail.",
      );
      await refresh();
      void useStore.getState().refresh();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <Sheet
      open
      title="Inbox automation"
      width={475}
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <div className="grid grid-cols-1 p-5 gap-5">
        <div>
          <h2 className="text-xl font-medium">Sort mail and prepare replies</h2>
          <p className="mt-1 text-sm text-t2">
            Choose an inbox. Each account has its own automation setting.
          </p>
        </div>
        <select
          aria-label="AI inbox"
          className={field}
          disabled={busy}
          value={id}
          onChange={(e) => {
            set(e.target.value);
            tell("");
            warn("");
          }}
        >
          {data.boxes.map((b) => (
            <option value={b.id} key={b.id}>
              {b.user}
            </option>
          ))}
        </select>
        <Card flush className="divide-y divide-line">
          {[
            "Sort into Needs you and FYI",
            "Save new reply drafts",
            "Send messages",
            "Trash mail or discard drafts",
          ].map((item, i) => (
            <div className="p-3 flex items-center gap-2 text-sm" key={item}>
              {i < 2 ? (
                <Check size={16} className="text-ok" />
              ) : (
                <ShieldCheck size={16} />
              )}
              <span className="flex-1">{item}</span>
              <span className="text-t2">
                {i < 2 ? "Automatic" : "Only you"}
              </span>
            </div>
          ))}
        </Card>
        {chat && (
          <Button size="md" disabled={busy} onClick={() => void useChatModel()}>
            Use {chat.label} for mail
          </Button>
        )}
        <button
          className="text-left flex gap-2 items-center"
          onClick={() => settings("models")}
        >
          <Sparkles size={16} />
          {model ||
            (chat ? "Choose another model" : "Choose a model for automation")}
          <ArrowUpRight size={15} />
        </button>
        <p className="text-sm text-t2">
          Sorting sends subjects and message excerpts to this model. Labels and
          drafts stay in Logios. Existing drafts are skipped. Provider fees may
          apply. Keep independent mailbox tools disconnected from your agent.
        </p>
        <Button
          size="md"
          variant="solid"
          className="h-10"
          disabled={!model || busy || !box?.online || box.canAutomate === false}
          onClick={() => void perform("run")}
        >
          {busy ? "Working…" : "Sort and draft up to 8 recent messages"}
        </Button>
        {box?.aiAllowed !== false && box?.canAutomate === false && (
          <button
            className="text-sm text-warn text-left"
            onClick={() => {
              close();
              settings("access");
            }}
          >
            Automation needs permission to read, sort and draft for this inbox.
            Review Chat access ↗
          </button>
        )}
        {box?.aiAllowed === false && (
          <button
            className="text-sm text-warn text-left"
            onClick={() => settings("mail")}
          >
            Chat access is off for this Gmail account. Edit inbox permissions ↗
          </button>
        )}
        <div className="border-t border-line pt-4 flex gap-4 items-center">
          <span className="flex-1">
            <span className="block font-medium">New mail</span>
            <span className="text-sm text-t2">
              {box?.auto
                ? "Automatic · Checks every 90 seconds"
                : "Only when you ask"}
            </span>
          </span>
          <Button
            disabled={
              busy ||
              (!box?.auto &&
                (!model || !box?.online || box.canAutomate === false))
            }
            onClick={() => void perform(box?.auto ? "stop" : "enable")}
          >
            {box?.auto ? "Stop automation" : "Turn on automation"}
          </Button>
        </div>
        {(feedback || box?.last) && (
          <p role="status" className="text-sm">
            {feedback || box?.last}
          </p>
        )}
        {error && (
          <p role="alert" className="text-warn">
            {error}
          </p>
        )}
        <Button size="md" variant="ghost" onClick={drafts}>
          <Mail size={15} />
          View drafts
        </Button>
      </div>
    </Sheet>
  );
}
