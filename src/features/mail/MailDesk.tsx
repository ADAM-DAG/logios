import { InboxGroups, groupKey, type InboxGroup } from "./InboxGroups";
import { Recipients, recipientsOK, upload } from "./Recipients";
import { MailContext, statusPatch } from "./workspace";
import { MessageWindow } from "./MessageWindow";
import { Body, replyOthers, type MailContent } from "./MailContent";
import type { JSONContent } from "@tiptap/react";
import { lazy, Suspense, useContext, useSyncExternalStore, useMemo, useState, useEffect, useRef, type ReactNode } from "react";
import {
  Square,
  SquareCheck,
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
import { api, json, post } from "@/lib/api";
import { focusComposer } from "@/features/chat/bus";
import { History } from "./History";
import type { AI } from "@/app/Models";
import type { Mailbox } from "@/app/MailboxSettings";

const MailEditor = lazy(() => import("./MailEditor"));

type Box = Mailbox & {
  canAutomate?: boolean;
  canDraft?: boolean;
  auto: boolean;
  last?: string;
  cursor?: unknown;
};
export type Row = MailContent & {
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
export type Workspace = {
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

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const messageTime = (at: number, day: string) =>
  !at ? "" : (day === "Today" || day === "Yesterday" ? timeFormat : dayFormat).format(at);
type MailState = "open" | "done" | "waiting";
async function setStatus(ids: string[], state: MailState) {
  await api.setStatus(ids, state);
  window.dispatchEvent(new CustomEvent("logios:mail-status", { detail: { ids, state } }));
  void useStore.getState().refresh();
}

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
  const session = useContext(MailContext)!;
  const data = useSyncExternalStore(session.subscribe, session.snapshot);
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
  const [term, find] = useState("");
  const [fetching, wait] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const loading = fetching || saving;
  const [checked, check] = useState<Set<string> | null>(null);
  const anchor = useRef<string | null>(null);
  function endSelection() {
    check(null);
    anchor.current = null;
  }
  useEffect(() => {
    endSelection();
    list.current?.scrollTo(0, 0);
  }, [folder, filter, category, priority, query, term]);
  useEffect(() => {
    if (!checked || saving) return;
    function cancel(event: KeyboardEvent) {
      if (event.key === "Escape" && !document.querySelector('[role="dialog"]')) endSelection();
    }
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [!!checked, saving]);
  const [extra, extend] = useState<Row[]>([]);
  const [cursors, position] = useState<Record<string, unknown>>();
  const [gaps, setGaps] = useState<string[]>([]);
  const pending = useRef<AbortController | null>(null);
  const pagePatches = useRef<Array<(rows: Row[]) => Row[]>>([]);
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
  async function reload(mode: "read" | "changed" | "fresh" = "changed") {
    const n = ++generation.current;
    try {
      await session.load(mode);
      if (generation.current === n) warn("");
    } catch (e) {
      if (generation.current === n) warn((e as Error).message);
    }
  }
  useEffect(() => {
    void reload("read");
    function statusChanged(event: Event) {
      // Older and provider pages live outside the shared workspace.
      const patch = statusPatch(event);
      extend(patch);
      if (pending.current) pagePatches.current.push(patch);
    }
    window.addEventListener("logios:mail-status", statusChanged);
    const timer = setInterval(() => {
      if (!document.hidden) void reload("read");
    }, 60000);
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
    session.load()
      .then((result) => {
        if (cancelled) return;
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
    endSelection();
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
  // Fold each body at most once while typing. The weak keys disappear with
  // their workspace or older page, and browsing without a query costs nothing.
  const searchIndex = useMemo(() => new WeakMap<Row | Draft, string>(), [data?.boxes]);
  const showPriority = folder === "Inbox" && !query;
  const { all, needs, total, draftIds, rowIds } = useMemo(() => {
    const local = (showDrafts ? drafts : isSent ? (data?.sent ?? []) : []).filter(
      (d) => matches(d.account),
    );
    const rows =
      isSent || showDrafts || provider
        ? []
        : (data?.rows ?? []).filter((m) => matches(m.account));
    const today = new Date();
    const draftIds = new Set(drafts.map((d) => d.id));
    const rowIds = new Set(rows.map(m => m.id));
    const filtered = [
      ...rows,
      ...extra.filter((m) => matches(m.account) && !rowIds.has(m.id)),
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
    const needle = query.trim().toLowerCase();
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
      .filter(m => {
        if (!needle || (term && m.row)) return true;
        const item = m.row ?? m.draft!;
        let text = searchIndex.get(item);
        if (text === undefined) {
          text = [
            m.title, m.from, m.address, m.body, m.account,
            boxes.find(b => b.id === m.account)?.label,
            m.row?.mailbox, m.row?.to, m.draft?.cc, m.draft?.bcc, m.row?.cc,
            ...(item.files ?? []).map(f => f.name),
          ].join(" ").toLowerCase();
          searchIndex.set(item, text);
        }
        return text.includes(needle);
      })
      .sort((a, b) => b.at - a.at);
    let top = 0;
    let previous = "";
    const entries = all.map(item => {
      const day = mailDay(item.at, today);
      const heading = day !== previous ? day : "";
      const height = 132 + (heading ? 32 : 0);
      const entry = { ...item, day, heading, top, height };
      top += height;
      previous = day;
      return entry;
    });
    return { all: entries, needs, total: filtered.length, draftIds, rowIds };
  }, [data, filter, extra, category, priority, folder, term, query, searchIndex]);
  const reopening = folder === "Done";
  const eligible = useMemo(() => {
    const matches = new Map<string, Row>();
    for (const { row } of all) {
      if (row && !isSent && !row.sent && (reopening ? row.state !== "open" : row.state === "open"))
        matches.set(row.id, row);
    }
    return matches;
  }, [all, isSent, reopening]);
  const chosen = checked ? [...eligible.values()].filter(m => checked.has(m.id)) : [];
  function toggle(id: string, range: boolean) {
    const next = new Set(checked);
    if (!eligible.has(id)) return;
    const ids = [...eligible.keys()];
    const start = range && anchor.current ? ids.indexOf(anchor.current) : -1;
    const end = ids.indexOf(id);
    if (start >= 0) {
      for (const key of ids.slice(Math.min(start, end), Math.max(start, end) + 1)) next.add(key);
    } else {
      if (next.has(id)) next.delete(id);
      else next.add(id);
      anchor.current = id;
    }
    check(next);
  }
  async function changeStatus(messages: Row[], state: "open" | "done") {
    if (loading || !messages.length) return;
    setSaving(true);
    warn("");
    const ids = messages.map(m => m.id);
    try {
      await setStatus(ids, state);
      // Keep reading near the messages just filed instead of jumping to the top.
      if (!provider && active && ids.includes(active.id)) {
        const removed = new Set(ids);
        const index = all.indexOf(active);
        const next = all.slice(index + 1).find(m => !removed.has(m.id))
          ?? all.slice(0, index).findLast(m => !removed.has(m.id));
        pick(next?.id ?? null);
      }
      endSelection();
      read(false);
      const label = ids.length === 1 ? "1 message" : ids.length + " messages";
      toast(label + (state === "done" ? " marked done" : " reopened"), async () => {
        try {
          // Done also contains waiting messages. Undo restores their exact status.
          for (const prior of ["open", "done", "waiting"] as const) {
            const restore = messages.filter(m => m.state === prior).map(m => m.id);
            if (restore.length) await setStatus(restore, prior);
          }
        } catch {
          toast("Couldn’t undo the change. Check Done and try again.");
        }
      });
    } catch (e) {
      warn("Couldn’t update mail. " + (e as Error).message);
    } finally {
      setSaving(false);
    }
  }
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
    pagePatches.current = [];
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
      for (const patch of pagePatches.current) result.rows = patch(result.rows);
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
              session.setGroups(groups);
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
            disabled={loading || refreshing}
            onClick={async () => {
              clearSearch();
              endSelection();
              setRefreshing(true);
              await reload("fresh");
              setRefreshing(false);
              void useStore.getState().refresh();
            }}
          >
            <RefreshCw size={15} className={refreshing ? "motion-safe:animate-spin" : undefined} />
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
                    {value: "fyi", label: "FYI", count: total - needs},
                    {value: "All", label: "All", count: total},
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
                {(checked || !!eligible.size) && (
                  <Button variant="ghost" className="px-1 text-t1" disabled={loading}
                    title={checked ? "Cancel selection (Esc)" : "Select messages (⌘-click or Shift-click for a range)"}
                    onClick={() => checked ? endSelection() : check(new Set())}>
                    {checked ? "Cancel" : "Select"}
                  </Button>
                )}
              </div>
              {checked && (
                <div className="flex items-center px-3 py-2 gap-2 border-b border-line">
                  <label className="flex items-center gap-2 text-sm mr-auto cursor-pointer">
                    <input type="checkbox" className="size-4 accent-white"
                      aria-label="Select all loaded matches" title="Select all loaded matches"
                      disabled={loading || !eligible.size}
                      ref={el => { if (el) el.indeterminate = !!chosen.length && chosen.length < eligible.size; }}
                      checked={!!chosen.length && chosen.length === eligible.size}
                      onChange={e => {
                        anchor.current = null;
                        check(new Set(e.target.checked ? eligible.keys() : []));
                      }} />
                    <span aria-live="polite">{chosen.length ? chosen.length + " selected" : "Select all"}</span>
                  </label>
                  <Button variant="solid" disabled={loading || !chosen.length}
                    onClick={() => void changeStatus(chosen, reopening ? "open" : "done")}>
                    {saving ? "Saving…" : reopening ? "Reopen" : "Mark done"}
                  </Button>
                </div>
              )}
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
                className="relative overflow-y-auto flex-1 p-2"
                onKeyDown={(e) => {
                  if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
                  const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("[data-message]"));
                  const index = buttons.indexOf(e.target as HTMLButtonElement);
                  if (index < 0) return;
                  e.preventDefault();
                  const next = buttons[index + (e.key === "ArrowDown" ? 1 : -1)];
                  next?.focus();
                  if (!phone && !checked) next?.click();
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
                <MessageWindow entries={all}>{item => {
                  const { day } = item;
                  const files = (item.row ?? item.draft)?.files;
                  const name = item.from || item.address;
                  const selectable = eligible.has(item.id);
                  const selected = !!checked?.has(item.id) && !!selectable;
                  return (
                    <button
                      data-message=""
                      disabled={!!checked && (!selectable || loading)}
                      role={checked ? "checkbox" : undefined}
                      aria-checked={checked ? selected : undefined}
                      onClick={event => {
                        if (checked || (selectable && !loading && (event.metaKey || event.ctrlKey))) {
                          toggle(item.id, event.shiftKey);
                          return;
                        }
                        pick(item.id);
                        read(true);
                      }}
                      aria-pressed={checked ? undefined : active?.id === item.id && !phone}
                      className="w-full h-[132px] text-left px-2.5 py-3 rounded-xl hover:bg-card-hover aria-pressed:bg-fill-2 aria-checked:bg-fill-2 disabled:opacity-50 flex gap-2.5"
                    >
                      {checked ? (
                        <span className="size-8 mt-0.5 grid place-items-center shrink-0">
                          {selected ? <SquareCheck size={19} /> : selectable && <Square size={19} className="text-t2" />}
                        </span>
                      ) : <Avatar name={name} size={32} className="mt-0.5" />}
                      <span className="min-w-0 flex-1 grid content-start gap-0.5">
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
                              {provider && item.row.state !== "open" ? "Done" : item.row.bucket === "needs" ? "Needs you" : "FYI"}
                            </span>
                          )}
                          {item.draft?.by === "ai" && (
                            <span className="flex gap-1 items-center"><Sparkles size={12} /> AI</span>
                          )}
                          {!showDrafts && draftIds.has(item.id) && <span className="text-warn">Draft</span>}
                        </span>
                      </span>
                    </button>
                  );
                }}</MessageWindow>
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
                              ? "You’re caught up." + (total ? " See FYI for updates." : "")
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
                  {!checked && row && !row.sent && !isSent && (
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
                        onClick={() => void changeStatus([row], row.state !== "open" ? "open" : "done")}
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
                {!checked && !isSent && !row?.sent && (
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
                            rowIds.has(row.id) && (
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
        <Suspense fallback={<p role="status" className="py-4 text-t2">Loading editor…</p>}>
          <MailEditor
            d={d}
            busy={busy}
            edit={(patch) => edit((prev) => ({ ...prev, ...patch }))}
            warn={warn}
          />
        </Suspense>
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
