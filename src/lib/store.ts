import { create } from "zustand";
import { chatRequest } from "./chatRetry";
import { api, followReply, streamChat, type ChatEvent, type LiveSnapshot } from "./api";
import { createSnapshot, type Snapshot } from "./mock";
import type {
  ChatMessage,
  FeedMessage,
  Mail,
  MailState,
  Route,
  SourceId,
  SourceState,
  Subscription,
  Thread,
  Toast,
} from "./types";

const uid = () => Math.random().toString(36).slice(2, 9);

// Only a tab with this authenticated login can resume these replies.
// Older servers without a scope keep chat in memory.
let browserScope = "";
const MODEL_KEY = "hermes.model.v1";
const CHAT_KEY = "hermes.chat.v1";
const read = <T>(key: string, fallback: T): T => {
  try {
    if (!browserScope) return fallback;
    const raw = sessionStorage.getItem(key + "." + browserScope);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    if (browserScope) sessionStorage.setItem(key + "." + browserScope, JSON.stringify(value));
  } catch {
    /* private mode: keep going without persistence */
  }
};

/* ---------------- Scheduled messages into the chat ---------------- */

// Ids of feed messages this browser has already put in its chat, so clearing
// the chat never brings them back.
const FEED_KEY = "hermes.feed.seen.v1";
/** Bumped when the chat is cleared, so a reply still arriving doesn't come back. */
let chatEpoch = 0;
const FEED_FIRST_DAYS = 3;

/** The chat with any feed messages it hasn't had yet, in time order. */
function withFeed(chat: ChatMessage[], feed: FeedMessage[] | undefined): ChatMessage[] {
  if (!feed?.length) return chat;
  const had = read<string[] | null>(FEED_KEY, null);
  const seen = new Set(had ?? []);
  const inChat = new Set(chat.map((m) => m.id));
  // A browser that has never seen the feed gets the last few days, not the whole history.
  const since = had === null ? Date.now() - FEED_FIRST_DAYS * 86400e3 : 0;
  const fresh = feed.filter((f) => !seen.has(f.id) && !inChat.has(`feed-${f.id}`) && f.at >= since);
  write(FEED_KEY, [...new Set([...(had ?? []), ...feed.map((f) => f.id)])].slice(-300));
  if (!fresh.length) return chat;
  const added: ChatMessage[] = fresh.map((f) => ({
    id: `feed-${f.id}`,
    role: "hermes",
    at: f.at,
    title: f.title,
    parts: [{ type: "text", text: f.text }],
  }));
  // Never slide anything in above a reply that is still being written.
  const next = chat.some((m) => m.streaming) ? [...chat, ...added] : [...chat, ...added].sort((a, b) => a.at - b.at);
  write(CHAT_KEY, next.slice(-80));
  return next;
}

const ROUTES: Route[] = ["home", "mail", "code", "machines"];
const params = new URLSearchParams(location.search);
const routeFromHash = (): Route => {
  const r = location.hash.replace(/^#\/?/, "") as Route;
  return ROUTES.includes(r) ? r : "home";
};
const initialChatOpen = () => {
  if (params.has("chat")) return params.get("chat") === "1";
  return window.innerWidth >= 1360;
};

export type MailTab = "needs" | "fyi" | "handled";

interface UIState {
  /** The board supplied its first authenticated snapshot. */
  live: boolean;
  overview?: LiveSnapshot["overview"];
  lastSync?: number;
  syncError: boolean;
  refreshing: boolean;
  reopenMail: (id: string) => Promise<void>;
  /** The first snapshot has been asked for and answered (or there is no server). */
  booted: boolean;
  /** Health of each data source (live mode). */
  sources: Partial<Record<SourceId, SourceState>>;
  /** Open conversations in Logios per bucket; the lists are capped (live mode). */
  mailCounts: { needs: number; fyi: number } | null;
  route: Route;
  chatOpen: boolean;
  paletteOpen: boolean;
  subscriptionsOpen: boolean;
  mailAction?: "compose" | "drafts" | "automation";
  mailTab: MailTab;
  selectedMailId: string | null;
  /** Phone only: the reader is pushed over the list. */
  readerOpen: boolean;
  hermesTyping: boolean;
  /** Whether Logios is creating a briefing, or the last attempt failed. */
  digestState: "idle" | "loading" | "error";
  toasts: Toast[];
}

interface Actions {
  go: (route: Route, mailAction?: UIState["mailAction"]) => void;
  setChatOpen: (open: boolean) => void;
  toggleChat: () => void;
  setPaletteOpen: (open: boolean) => void;
  setSubscriptionsOpen: (open: boolean) => void;

  setMailTab: (tab: MailTab) => void;
  selectMail: (id: string | null) => void;
  /** Jump to Mail with this message open. */
  openMail: (id: string) => void;
  setReaderOpen: (open: boolean) => void;
  /**
   * Close a mail out. Selects the next one and offers undo.
   * Live mode writes to Logios: archived = done, snoozed = waiting on them.
   * ("sent" only exists on sample data; live mode uses `saveDraft`.)
   */
  resolveMail: (id: string, state: Exclude<MailState, "open">, message: string) => void;
  /** Same for many at once, with one toast and one undo. */
  resolveMails: (ids: string[], state: Exclude<MailState, "open">, message: string) => void;
  updateDraft: (id: string, draft: string) => void;
  /** Live: fetch the conversation and any brief Hermes already wrote. */
  loadMail: (id: string) => Promise<void>;
  /** Live: have Hermes read the conversation and write a brief (and a draft if a reply is due). */
  requestBrief: (id: string) => Promise<void>;
  /** Live: hand the draft to Logios. It is sent from Logios, never from here. */
  saveDraft: (id: string) => Promise<void>;
  /**
   * Live: have Hermes write the reply now. With an instruction ("shorter",
   * "say no politely") it revises the current draft instead. `mail.drafting`
   * is true while it works (10 to 60 seconds).
   */
  draftWithHermes: (id: string, instruction?: string) => Promise<void>;

  /** Settle finished threads (sample data only; T3 Code has no remote settle yet). */
  settleThreads: (ids: string[]) => void;
  startThread: (title: string, project: string) => Thread;

  addSubscription: (sub: Subscription) => void;
  updateSubscription: (id: string, patch: Partial<Subscription>) => void;
  removeSubscription: (id: string) => void;

  model: string;
  chooseModel: (model: string) => void;
  reviewDraftId?: string;
  dismissMailReview: (id: string) => void;
  sendChat: (text: string, images?: string[], model?: string, confirm?: boolean) => void;
  clearChat: () => void;

  /** Refresh the briefing with current mail and service status. */
  refreshDigest: () => Promise<void>;

  toast: (message: string, undo?: () => void, link?: Toast["link"]) => void;
  dismissToast: (id: string) => void;

  /** Pull the latest state from the server. Resolves false when there is no server. */
  refresh: (fresh?: boolean) => Promise<boolean>;
}

export type Store = Snapshot & UIState & Actions;

const snapshot = createSnapshot();

/** This tab asked for a new briefing and is still waiting for it. */
let digestPending = false;

/** Mails the user just resolved: keep them hidden until Logios catches up. */
let latestRefresh = 0;
const justResolved = new Map<string, number>();
const HIDE_MS = 3 * 60e3;

/** Conversations being fetched right now, by mail id. */
const mailLoads = new Map<string, Promise<void>>();

const persistSubs = (subs: Subscription[], live: boolean) => {
  if (live) api.saveSubscriptions(subs).catch(() => {});
};

const tifmailStatus = { archived: "done", snoozed: "waiting", sent: "done" } as const;

export const useStore = create<Store>((set, get) => ({
  ...snapshot,

  live: false,
  syncError: false,
  refreshing: false,
  booted: false,
  sources: {},
  mailCounts: null,
  route: routeFromHash(),
  chatOpen: initialChatOpen(),
  paletteOpen: false,
  subscriptionsOpen: false,
  mailTab: "needs",
  selectedMailId: null,
  readerOpen: false,
  hermesTyping: false,
  digestState: "idle",
  toasts: [],

  go: (route, mailAction) => {
    if (location.hash !== `#/${route}`) history.replaceState(null, "", `#/${route}`);
    set({ route, mailAction });
  },
  setChatOpen: (chatOpen) => set({ chatOpen }),
  toggleChat: () => set((s) => ({ chatOpen: !s.chatOpen })),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setSubscriptionsOpen: (subscriptionsOpen) => set({ subscriptionsOpen }),

  setMailTab: (mailTab) => {
    const first = get().mails.find((m) => m.state === "open" && m.bucket === (mailTab === "fyi" ? "fyi" : "needs"));
    set({ mailTab, selectedMailId: mailTab === "handled" ? null : (first?.id ?? null) });
  },
  selectMail: (selectedMailId) => set({ selectedMailId, readerOpen: selectedMailId !== null }),
  openMail: (id) => {
    const mail = get().mails.find((m) => m.id === id);
    if (!mail) return;
    get().go("mail");
    set({ mailTab: mail.bucket, selectedMailId: id, readerOpen: true });
  },
  setReaderOpen: (readerOpen) => set({ readerOpen }),

  reopenMail: async (id) => {
    try {
      await api.setStatus([id], "open");
      justResolved.delete(id);
      if (await get().refresh()) get().openMail(id);
    } catch {
      get().toast("Could not reopen this message. Try again.");
    }
  },
  resolveMail: (id, state, message) => {
    const { mails, selectedMailId, live } = get();
    const mail = mails.find((m) => m.id === id);
    if (!mail || mail.state !== "open") return;
    const siblings = mails.filter((m) => m.state === "open" && m.bucket === mail.bucket);
    const index = siblings.findIndex((m) => m.id === id);
    const next = siblings[index + 1] ?? siblings[index - 1];
    set({
      mails: mails.map((m) => (m.id === id ? { ...m, state } : m)),
      selectedMailId: selectedMailId === id ? (next?.id ?? null) : selectedMailId,
      readerOpen: false,
    });
    if (live) {
      justResolved.set(id, Date.now());
      api
        .setStatus([id], tifmailStatus[state])
        .then(() => get().refresh())
        .catch((e: Error) => {
          justResolved.delete(id);
          set((s) => ({ mails: s.mails.map((m) => (m.id === id ? { ...m, state: "open" } : m)) }));
          get().toast(`Logios refused the change: ${e.message}`);
        });
    }
    get().toast(message, () => {
      justResolved.delete(id);
      if (get().live)
        api
          .setStatus([id], "open")
          .then(() => get().refresh())
          .catch(() => get().toast("Could not undo this change."));
      set((s) => ({
        mails: s.mails.map((m) => (m.id === id ? { ...m, state: "open" } : m)),
        selectedMailId: id,
      }));
    });
  },
  resolveMails: (ids, state, message) => {
    const target = new Set(ids.filter((id) => get().mails.some((m) => m.id === id && m.state === "open")));
    if (target.size === 0) return;
    const list = [...target];
    set((s) => ({
      mails: s.mails.map((m) => (target.has(m.id) ? { ...m, state } : m)),
      selectedMailId: s.selectedMailId && target.has(s.selectedMailId) ? null : s.selectedMailId,
      readerOpen: false,
    }));
    if (get().live) {
      list.forEach((id) => justResolved.set(id, Date.now()));
      api
        .setStatus(list, tifmailStatus[state])
        .then(() => get().refresh())
        .catch(() => {
          list.forEach((id) => justResolved.delete(id));
          set((s) => ({ mails: s.mails.map((m) => (target.has(m.id) ? { ...m, state: "open" } : m)) }));
          get().toast("Could not update these messages. Try again.");
        });
    }
    get().toast(message, () => {
      list.forEach((id) => justResolved.delete(id));
      if (get().live)
        api
          .setStatus(list, "open")
          .then(() => get().refresh())
          .catch(() => get().toast("Could not undo these changes."));
      set((s) => ({ mails: s.mails.map((m) => (target.has(m.id) ? { ...m, state: "open" } : m)) }));
    });
  },
  updateDraft: (id, draft) =>
    set((s) => ({ mails: s.mails.map((m) => (m.id === id ? { ...m, draft, draftSaved: false } : m)) })),

  loadMail: async (id) => {
    if (!get().live) return;
    const mail = get().mails.find((m) => m.id === id);
    if (!mail || mail.loaded) return;
    // Opening a mail and prefetching it as a neighbour can ask at once; share the request.
    const pending = mailLoads.get(id);
    if (pending) return pending;
    const run = (async () => {
      try {
        const d = await api.mail(id);
        set((s) => ({
          mails: s.mails.map((m) =>
            m.id === id
              ? {
                  ...m,
                  loaded: true,
                  messages: d.messages,
                  body: d.messages.filter((x) => x.kind === "incoming").at(-1)?.text ?? m.body,
                  summary: d.summary ?? m.summary,
                  brief: d.brief ?? m.brief,
                  briefState: d.brief?.length ? "ready" : (m.briefState ?? "idle"),
                  draft: m.draft ?? d.draft,
                }
              : m,
          ),
        }));
      } catch (e) {
        if (get().selectedMailId === id) get().toast(`Couldn't load the conversation: ${(e as Error).message}`);
      } finally {
        mailLoads.delete(id);
      }
    })();
    mailLoads.set(id, run);
    return run;
  },
  requestBrief: async (id) => {
    if (!get().live || !get().overview?.mailModel) return;
    const mail = get().mails.find((m) => m.id === id);
    if (!mail || mail.briefState === "loading") return;
    const patch = (p: Partial<Mail>) => set((s) => ({ mails: s.mails.map((m) => (m.id === id ? { ...m, ...p } : m)) }));
    patch({ briefState: "loading" });
    try {
      const d = await api.brief(id);
      const current = get().mails.find((m) => m.id === id);
      patch({
        briefState: "ready",
        brief: d.brief ?? [],
        summary: d.summary ?? current?.summary ?? "",
        // Never overwrite something he has typed.
        draft: current?.draft?.trim() ? current.draft : d.draft,
      });
    } catch {
      patch({ briefState: "error" });
    }
  },
  saveDraft: async (id) => {
    const mail = get().mails.find((m) => m.id === id);
    if (!mail?.draft?.trim() || !get().live) return;
    try {
      const r = await api.saveDraft(id, mail.draft);
      if (!r.ok) throw new Error(r.message ?? "rejected");
      set((s) => ({ mails: s.mails.map((m) => (m.id === id ? { ...m, draftSaved: true } : m)) }));
      get().toast("Draft saved in Logios", undefined, mail.url ? { label: "Open Logios", href: mail.url } : undefined);
    } catch (e) {
      get().toast(`Logios didn't take the draft: ${(e as Error).message}`);
    }
  },

  draftWithHermes: async (id, instruction) => {
    const mail = get().mails.find((m) => m.id === id);
    if (!mail || mail.drafting || !get().live) return;
    if (!get().overview?.mailModel) {
      get().toast("Ask about your inbox in chat to allow access.");
      return;
    }
    const patch = (p: Partial<Mail>) => set((s) => ({ mails: s.mails.map((m) => (m.id === id ? { ...m, ...p } : m)) }));
    patch({ drafting: true });
    try {
      const d = await api.writeDraft(id, instruction, mail.draft?.trim() ? mail.draft : undefined);
      if (!d.draft) throw new Error("no draft came back");
      const current = get().mails.find((m) => m.id === id);
      patch({
        drafting: false,
        draft: d.draft,
        draftSaved: false,
        // Writing the reply meant reading the mail, so the brief comes for free.
        ...(current && current.brief.length === 0 && d.brief?.length
          ? { brief: d.brief, briefState: "ready" as const, summary: d.summary ?? current.summary }
          : {}),
      });
    } catch (e) {
      patch({ drafting: false });
      get().toast(`Couldn’t draft a reply. Check AI defaults. ${(e as Error).message}`);
    }
  },

  settleThreads: (ids) => {
    const target = new Set(ids.filter((id) => get().threads.some((t) => t.id === id && !t.settled)));
    if (target.size === 0) return;
    set((s) => ({
      threads: s.threads.map((t) => (target.has(t.id) ? { ...t, settled: true } : t)),
      settledTotal: s.settledTotal + target.size,
    }));
    get().toast(target.size === 1 ? "Thread settled" : `${target.size} threads settled`, () =>
      set((s) => ({
        threads: s.threads.map((t) => (target.has(t.id) ? { ...t, settled: false } : t)),
        settledTotal: s.settledTotal - target.size,
      })),
    );
  },
  startThread: (title, project) => {
    const now = Date.now();
    const thread: Thread = {
      id: `t-${uid()}`,
      title,
      project,
      provider: "claude",
      model: "Opus 5.5",
      status: "running",
      settled: false,
      startedAt: now,
      updatedAt: now,
      tokens: 0,
    };
    set((s) => ({ threads: [thread, ...s.threads], startedToday: s.startedToday + 1 }));
    return thread;
  },

  addSubscription: (sub) => {
    const subscriptions = [...get().subscriptions, get().live ? { ...sub, connected: false } : sub];
    persistSubs(subscriptions, get().live);
    set({ subscriptions });
  },
  updateSubscription: (id, patch) => {
    const subscriptions = get().subscriptions.map((s) => (s.id === id ? { ...s, ...patch } : s));
    persistSubs(subscriptions, get().live);
    set({ subscriptions });
  },
  removeSubscription: (id) => {
    const before = get().subscriptions;
    const removed = before.find((s) => s.id === id);
    if (!removed) return;
    const subscriptions = before.filter((s) => s.id !== id);
    persistSubs(subscriptions, get().live);
    set({ subscriptions });
    get().toast(`${removed.name} ${removed.plan} removed`, () => {
      persistSubs(before, get().live);
      set({ subscriptions: before });
    });
  },

  model: "",
  chooseModel: (model) => {
    write(MODEL_KEY, model);
    set({ model });
  },
  sendChat: (text, images, model, confirm) => {
    if (!get().live) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    const previous = get().chat.at(-1)?.runId;
    const mine: ChatMessage = {
      id: uid(), role: "me", at: Date.now(), parts: [{ type: "text", text: trimmed }],
      request: chatRequest(model, images, confirm),
    };
    set((s) => ({ chat: [...s.chat, mine], hermesTyping: true, chatOpen: true }));

    // Live: stream the real Hermes as a named reply, so a dropped connection
    // or a reload picks it up again instead of losing it.
    const runId = "web-" + crypto.randomUUID();
    set((s) => ({ chat: s.chat.map((m) => (m.id === mine.id ? { ...m, runId } : m)) }));
    write(CHAT_KEY, get().chat.slice(-80));
    followHermes(runId, (onEvent) => streamChat(trimmed, runId, onEvent, images, model, previous, confirm));
  },
  dismissMailReview: (id) => {
    set((s) => ({
      chat: s.chat.map((m) =>
        m.id === id && m.mail?.statusAction
          ? { ...m, mail: { ...m.mail, confirm: false, more: false } }
          : m,
      ),
    }));
    write(CHAT_KEY, get().chat.slice(-80));
  },
  clearChat: () => {
    chatEpoch += 1;
    write(CHAT_KEY, []);
    set({ chat: [], hermesTyping: false });
    // Start a fresh conversation on Hermes's side too.
    if (get().live) void fetch("/api/chat/reset", { method: "POST" }).catch(() => {});
  },

  refreshDigest: async () => {
    if (get().digestState === "loading") return;
    set({ digestState: "loading" });
    if (!get().live) {
      set({ digestState: "error" });
      return;
    }
    digestPending = true;
    try {
      const digest = await api.digest();
      digestPending = false;
      set({ digest, digestState: "idle" });
      void get().refresh();
    } catch {
      digestPending = false;
      set({ digestState: "error" });
    }
  },

  toast: (message, undo, link) => set((s) => ({ toasts: [...s.toasts.slice(-2), { id: uid(), message, undo, link }] })),
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  refresh: async (fresh = false) => {
    const request = ++latestRefresh;
    set({ refreshing: true });
    let snap: LiveSnapshot;
    try {
      snap = await api.snapshot(fresh);
      if (request !== latestRefresh) return false;
    } catch {
      if (request === latestRefresh) set({ syncError: true, refreshing: false });
      return false;
    }
    const s = get();
    const nextScope = snap.browserScope ?? "";
    if (s.live && nextScope !== browserScope) {
      // Another tab changed the login. Never merge its mail or pending replies.
      chatEpoch += 1;
      location.reload();
      return false;
    }
    browserScope = nextScope;
    const now = Date.now();
    for (const [id, at] of justResolved) if (now - at > HIDE_MS) justResolved.delete(id);

    // Keep what the user has open or typed; take everything else from the server.
    const local = new Map(s.mails.map((m) => [m.id, m]));
    const mails = snap.mails
      .filter((m) => !justResolved.has(m.id))
      .map((m): Mail => {
        const mine = s.live ? local.get(m.id) : undefined;
        if (!mine) return m;
        return {
          ...m,
          brief: mine.brief.length ? mine.brief : m.brief,
          briefState: mine.briefState ?? m.briefState,
          summary: mine.briefState === "ready" ? mine.summary : m.summary,
          draft: mine.draft ?? m.draft,
          draftSaved: mine.draftSaved,
          drafting: mine.drafting,
          messages: mine.messages,
          loaded: mine.loaded,
          body: mine.body || m.body,
        };
      });

    const firstLive = !s.live;
    const stillThere = s.selectedMailId && mails.some((m) => m.id === s.selectedMailId);
    set({
      live: true,
      lastSync: Date.now(),
      syncError: false,
      refreshing: false,
      overview: snap.overview,
      sources: snap.sources,
      mailCounts: snap.mailCounts,
      mails,
      handled: snap.handled,
      mailTotalToday: snap.mailTotalToday,
      threads: snap.threads,
      settledTotal: snap.settledTotal,
      startedToday: snap.startedToday,
      usage: snap.usage,
      projects: snap.projects,
      machines: snap.machines,
      subscriptions: snap.subscriptions,
      digest: snap.digest,
      // Another device may have started a briefing; a failed one stays failed until retried.
      digestState: snap.digestRunning || digestPending ? "loading" : get().digestState === "error" ? "error" : "idle",
      model: firstLive ? read(MODEL_KEY, "") : s.model,
      chat: withFeed(firstLive ? read<ChatMessage[]>(CHAT_KEY, []) : get().chat, snap.feed),
      ...(firstLive || !stillThere
        ? { selectedMailId: mails.find((m) => m.bucket === (s.mailTab === "fyi" ? "fyi" : "needs"))?.id ?? null }
        : {}),
    });
    if (firstLive) resumeHermes();
    return true;
  },
}));

/**
 * Show a named Hermes reply as it streams. The reply message appears with the
 * first text or tool activity; until then `hermesTyping` shows the dots.
 */
function followHermes(runId: string, run: (onEvent: (e: ChatEvent) => void) => Promise<void>) {
  const get = useStore.getState;
  const set = useStore.setState;
  const find = () => get().chat.find((m) => m.role === "hermes" && m.runId === runId);
  const epoch = chatEpoch;
  const patch = (fn: (m: ChatMessage) => ChatMessage) => {
    if (epoch !== chatEpoch) return;
    if (!find()) {
      const reply: ChatMessage = {
        id: uid(),
        runId,
        role: "hermes",
        at: Date.now(),
        parts: [{ type: "text", text: "" }],
        streaming: true,
      };
      set((s) => ({ chat: [...s.chat, reply], hermesTyping: false }));
    }
    set((s) => ({ chat: s.chat.map((m) => (m.role === "hermes" && m.runId === runId ? fn(m) : m)) }));
  };
  const text = (m: ChatMessage) => (m.parts[0]?.type === "text" ? m.parts[0].text : "");
  const withText = (m: ChatMessage, value: string): ChatMessage => ({ ...m, parts: [{ type: "text", text: value }] });
  if (!find()) set({ hermesTyping: true });
  run((e) => {
    if (e.type === "delta") patch((m) => ({ ...withText(m, text(m) + e.text), activity: undefined }));
    else if (e.type === "activity") patch((m) => ({ ...m, activity: e.label }));
    else if (e.type === "error") patch((m) => ({ ...withText(m, e.message), error: true }));
    else if (e.type === "state" || e.type === "done") {
      if (e.done && e.mail) {
        if (e.mail.statusChange)
          window.dispatchEvent(new CustomEvent("logios:mail-status", { detail: e.mail.statusChange }));
        void get().refresh();
      }
      // The whole reply so far: replaces what this page had, so a reconnect never doubles text.
      // A fresh reply with nothing yet keeps showing the dots.
      if (!find() && !e.text && !e.activity && !e.done) return;
      patch((m) => ({
        ...withText(m, e.text || (e.done && !e.failed ? "No reply received." : text(m))),
        activity: e.activity ?? undefined,
        mail: e.mail,
        error: !!e.failed,
      }));
    }
  })
    .catch((e: Error) => patch((m) => ({ ...withText(m, e.message), error: true })))
    .finally(() => {
      if (epoch !== chatEpoch) return;
      if (find()) patch((m) => ({ ...m, streaming: false, activity: undefined }));
      else set({ hermesTyping: false });
      write(CHAT_KEY, get().chat.slice(-80));
    });
}

/** After a reload: pick up the reply that was still being written. */
function resumeHermes() {
  const { chat } = useStore.getState();
  const last = [...chat].reverse().find((m) => m.role === "me" || m.streaming);
  const runId = last?.runId;
  // Older chats saved before replies had names: just stop the spinner.
  const stale = chat.some((m) => m.streaming && m.runId !== runId);
  if (stale)
    useStore.setState((s) => ({
      chat: s.chat.map((m) => (m.streaming && m.runId !== runId ? { ...m, streaming: false } : m)),
    }));
  if (!runId) return;
  const answered = chat.some((m) => m.role === "hermes" && m.runId === runId && !m.streaming);
  if (!answered) followHermes(runId, (onEvent) => followReply(runId, onEvent));
}

window.addEventListener("hashchange", () => useStore.setState({ route: routeFromHash() }));

let syncStarted = false;
/** Connect to the board's server if there is one, then keep the data fresh. */
export function startLiveSync() {
  const tick = async () => {
    const store = useStore.getState();
    if (document.hidden || store.refreshing) return;
    await store.refresh();
    useStore.setState({ booted: true });
  };
  if (syncStarted) {
    void useStore.getState().refresh(true);
    return;
  }
  syncStarted = true;
  void tick();
  window.setInterval(() => {
    if (useStore.getState().syncError) void tick();
  }, 5000);
  window.setInterval(() => {
    if (!useStore.getState().syncError) void tick();
  }, 20000);
  document.addEventListener("visibilitychange", tick);
  window.addEventListener("online", tick);
}

/* ---------------- Selectors ---------------- */

export const openMails = (mails: Mail[], bucket: Mail["bucket"]) =>
  mails.filter((m) => m.state === "open" && m.bucket === bucket);

/**
 * How many open mails a bucket really has. On live data the lists are capped,
 * so this uses Logios's own total, less whatever was closed here since.
 */
export function mailCount(s: Pick<Store, "mails" | "mailCounts">, bucket: Mail["bucket"]) {
  const inBucket = s.mails.filter((m) => m.bucket === bucket);
  const open = inBucket.filter((m) => m.state === "open").length;
  if (!s.mailCounts) return open;
  return Math.max(open, s.mailCounts[bucket] - (inBucket.length - open));
}
/** Open "needs" mails that exist in Logios but are not in the loaded list. */
export const unloadedNeeds = (s: Pick<Store, "mails" | "mailCounts">) =>
  mailCount(s, "needs") - openMails(s.mails, "needs").length;

/** Threads that still want attention: not settled. */
export const liveThreads = (threads: Thread[]) => threads.filter((t) => !t.settled);

export const threadsBy = (threads: Thread[], status: Thread["status"]) =>
  liveThreads(threads).filter((t) => t.status === status);

/** Everything that needs the user: mail first-come, waiting threads mixed in. */
export interface QueueItem {
  kind: "mail" | "thread";
  id: string;
  mail?: Mail;
  thread?: Thread;
}
export function needsQueue(mails: Mail[], threads: Thread[]): QueueItem[] {
  // Each item gets a fixed rank from its place in the full data, so resolving
  // one never reorders the others: mail 0, thread 0, mail 1, mail 2, thread 1…
  const ranked: { rank: number; item: QueueItem }[] = [];
  mails
    .filter((m) => m.bucket === "needs")
    .forEach((mail, i) => {
      if (mail.state === "open") ranked.push({ rank: i, item: { kind: "mail", id: mail.id, mail } });
    });
  threads
    .filter((t) => t.status === "waiting")
    .forEach((thread, i) => {
      if (!thread.settled) ranked.push({ rank: i * 2 + 0.5, item: { kind: "thread", id: thread.id, thread } });
    });
  return ranked.sort((a, b) => a.rank - b.rank).map((r) => r.item);
}

// Dev only: lets screenshot steps drive state, e.g.
//   eval='__store.setState({ live: true })'
if (import.meta.env.DEV) (window as unknown as { __store: typeof useStore }).__store = useStore;
