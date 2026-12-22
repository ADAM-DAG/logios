import { create } from "zustand";
import { openMails, useStore, type MailTab } from "@/lib/store";
import type { Mail, MailState } from "@/lib/types";

/** How a row leaves the list: sent mail slides right, everything else left. */
export type ExitKind = "sent" | "archived" | "snoozed";

interface MailUi {
  /** Mail currently playing its send transition (sample data). */
  sendingId: string | null;
  /** Mail whose draft is being handed to Logios (live). */
  savingId: string | null;
  /** Read by the list's AnimatePresence so a leaving row knows where to go. */
  exit: { kind: ExitKind; bulk: boolean };
  /** Bumped to ask the reader to focus the draft (R / Enter). */
  focusDraft: number;
  /** An editor that is about to mount should take focus (Write reply). */
  focusOnMount: string | null;
  /** Project filter on the list (live mail carries a project). Null is all. */
  project: string | null;
  /** Live mails whose conversation Logios didn't deliver (the store only toasts). */
  loadFailed: Record<string, true>;
}

export const useMailUi = create<MailUi>(() => ({
  sendingId: null,
  savingId: null,
  exit: { kind: "archived", bulk: false },
  focusDraft: 0,
  focusOnMount: null,
  project: null,
  loadFailed: {},
}));

/** Fetch the conversation; remember a failure so the reader can stop the skeleton and offer a retry. */
export async function load(id: string) {
  const s = useStore.getState();
  if (!s.live) return;
  useMailUi.setState((u) => {
    if (!u.loadFailed[id]) return u;
    const { [id]: _, ...rest } = u.loadFailed;
    return { loadFailed: rest };
  });
  await s.loadMail(id);
  const after = useStore.getState();
  if (after.live && !after.mails.find((m) => m.id === id)?.loaded) {
    useMailUi.setState((u) => ({ loadFailed: { ...u.loadFailed, [id]: true } }));
  }
}

/* ---------------- The visible list ---------------- */

const D = 864e5;
const startOfDay = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export const DAY_LABELS = ["Today", "Yesterday", "This week", "Older"] as const;

/** 0 Today, 1 Yesterday, 2 This week (last 7 days), 3 Older. */
export function dayGroup(ms: number, now = Date.now()) {
  const today = startOfDay(now);
  if (ms >= today) return 0;
  if (ms >= today - D) return 1;
  if (ms >= today - 6 * D) return 2;
  return 3;
}

/**
 * The mails the list shows, in the order it shows them: open mail of the tab,
 * filtered by project, grouped by day. Within a day the incoming order is kept
 * (Hermes's priority on sample data, newest first from Logios). The list,
 * the reader's "n of m" and J/K all use this so they never disagree.
 */
export function visibleMails(mails: Mail[], tab: MailTab, project: string | null, now = Date.now()) {
  if (tab === "handled") return [];
  const list = openMails(mails, tab === "fyi" ? "fyi" : "needs").filter((m) => !project || m.project === project);
  return list
    .map((m, i) => ({ m, i, g: dayGroup(m.receivedAt, now) }))
    .sort((a, b) => a.g - b.g || a.i - b.i)
    .map((x) => x.m);
}

/** Read the visible list outside React (hotkeys, actions). */
export function currentList() {
  const s = useStore.getState();
  return visibleMails(s.mails, s.mailTab, useMailUi.getState().project);
}

/* ---------------- Actions ---------------- */

/**
 * resolveMail, but tells the list which way the row should leave, and keeps
 * the selection inside the filtered list (the store picks the next mail of
 * the whole bucket, which may be hidden by the project filter).
 */
export function resolve(id: string, state: Exclude<MailState, "open">, message: string) {
  const list = currentList();
  const i = list.findIndex((m) => m.id === id);
  const next = i >= 0 ? (list[i + 1] ?? list[i - 1]) : undefined;
  const wasSelected = useStore.getState().selectedMailId === id;
  useMailUi.setState({ exit: { kind: state === "sent" ? "sent" : state, bulk: false } });
  useStore.getState().resolveMail(id, state, message);
  if (wasSelected && useStore.getState().selectedMailId !== id) {
    useStore.setState({ selectedMailId: next?.id ?? null });
  }
}

const live = () => useStore.getState().live;

/** Live: marks the conversation Done in Logios. */
export const archive = (id: string) => resolve(id, "archived", live() ? "Marked done" : "Archived");
/** Live: marks it Waiting (on the other side). */
export const snooze = (id: string) => resolve(id, "snoozed", live() ? "Marked waiting" : "Snoozed until Monday 09:00");

/** Close many with one request and one undo. */
export function resolveAll(ids: string[], message: string) {
  if (ids.length === 0) return;
  useMailUi.setState({ exit: { kind: "archived", bulk: true } });
  useStore.getState().resolveMails(ids, "archived", message);
}

const SEND_MS = 420;
/** Sample data: play the send transition, then resolve. Never makes him wait more than ~0.4s. */
export function send(id: string) {
  if (useMailUi.getState().sendingId) return;
  useMailUi.setState({ sendingId: id });
  window.setTimeout(() => {
    resolve(id, "sent", "Sent");
    useMailUi.setState({ sendingId: null });
  }, SEND_MS);
}

/** Live: hand the draft to Logios. Nothing is sent from here. */
export async function saveDraft(id: string) {
  const s = useStore.getState();
  const mail = s.mails.find((m) => m.id === id);
  if (!mail?.draft?.trim() || mail.draftSaved || useMailUi.getState().savingId) return;
  useMailUi.setState({ savingId: id });
  try {
    await s.saveDraft(id);
  } finally {
    useMailUi.setState({ savingId: null });
  }
}

/** The primary reply action: Save draft when live, Send on sample data. */
export function commitReply(id: string) {
  if (live()) void saveDraft(id);
  else send(id);
}

/** When Hermes started reading each mail, for the elapsed time. */
export const briefStartedAt = new Map<string, number>();

/** Live: have Hermes read the conversation. Never automatic: it spends his AI subscription. */
export function askHermes(id: string) {
  const s = useStore.getState();
  const mail = s.mails.find((m) => m.id === id);
  if (!s.live || !mail || mail.briefState === "loading") return;
  briefStartedAt.set(id, Date.now());
  void s.requestBrief(id);
}

/** Live: open an empty editor so he can reply without Hermes. */
export function writeReply(id: string) {
  const mail = useStore.getState().mails.find((m) => m.id === id);
  if (!mail) return;
  if (mail.draft === undefined) {
    useMailUi.setState({ focusOnMount: id });
    useStore.getState().updateDraft(id, "");
  } else useMailUi.setState((u) => ({ focusDraft: u.focusDraft + 1 }));
}

/** Live: drop the local draft without touching the conversation. */
export function discardDraft(id: string) {
  useStore.setState((s) => ({
    mails: s.mails.map((m) => (m.id === id ? { ...m, draft: undefined, draftSaved: false } : m)),
  }));
}

/** Base address of Logios, from any conversation link. */
export function tifmailOrigin(mails: Mail[]) {
  for (const m of mails) {
    if (!m.url) continue;
    try {
      return new URL(m.url).origin;
    } catch {
      /* not a URL */
    }
  }
  return null;
}

/* ---------------- Text ---------------- */

/** Name to use when talking about the reply: the draft's greeting if it has one. */
export function replyName(mail: Mail) {
  const greet = mail.draft?.match(/^(?:hi|hey|hello|dear)\s+([^,\n!]+)/i)?.[1]?.trim();
  return greet || mail.from.split(" ")[0];
}

/** Reader timestamp: "08:41" today, "Thu 08:41" this week, "12 Nov" before. */
export function readerTime(ms: number, now = Date.now()) {
  const a = new Date(ms);
  const time = a.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (a.toDateString() === new Date(now).toDateString()) return time;
  if (now - ms < 6 * D) return `${a.toLocaleDateString("en-GB", { weekday: "short" })} ${time}`;
  return a.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

const QUOTE_HEADER = [
  /^\s*On\b.*\bwrote:\s*$/i,
  /^\s*Op\b.*\bschreef\b.*:\s*$/i,
  /^\s*-{2,}\s*(Original Message|Oorspronkelijk bericht|Forwarded message)\s*-{2,}\s*$/i,
  /^\s*_{8,}\s*$/,
];

/**
 * Split a plain-text message into what was written and the quoted tail
 * ("On Tue … wrote:" and the ">" lines after it). The tail is only split off
 * when it is long enough to be worth hiding.
 */
export function splitQuoted(text: string): { main: string; quoted: string | null } {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let cut = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const joined = i + 1 < lines.length ? `${line} ${lines[i + 1]}` : line;
    if (QUOTE_HEADER.some((r) => r.test(line))) {
      cut = i;
      break;
    }
    // "On Tue, 25 Nov 2026 at 10:02, Sara <sara@…>" wrapped onto a "wrote:" line.
    if (/^\s*On\b/i.test(line) && /\bwrote:\s*$/i.test(lines[i + 1] ?? "") && QUOTE_HEADER[0].test(joined)) {
      cut = i;
      break;
    }
    // A block of ">" lines that runs to the end.
    if (/^\s*>/.test(line) && lines.slice(i).every((l) => !l.trim() || /^\s*>/.test(l))) {
      cut = i;
      break;
    }
  }
  if (cut < 0) return { main: text.trim(), quoted: null };
  const main = lines.slice(0, cut).join("\n").trim();
  const quoted = lines.slice(cut).join("\n").trim();
  if (!main) return { main: text.trim(), quoted: null };
  if (quoted.split("\n").length < 2) return { main: text.trim(), quoted: null };
  return { main, quoted };
}

/** One line of a message, for collapsed headers. */
export function preview(text: string) {
  return splitQuoted(text).main.replace(/\s+/g, " ").trim();
}
