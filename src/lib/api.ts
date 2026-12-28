import type {
  Digest,
  FeedMessage,
  HandledGroup,
  Machine,
  Mail,
  MailMessage,
  ProjectUsage,
  Service,
  SourceId,
  SourceState,
  Subscription,
  Thread,
  UsageDay,
} from "./types";

/**
 * Client for the board's own server (`server/`), which talks to Logios,
 * Hermes, T3 Code and Tailscale. When the server isn't there (plain
 * `vite dev` on a laptop) every call fails and the app stays on sample data.
 */

export type HistorySummary = {total:number;messages:number;files:number;missing:number;at:number};
export type ConnectionRow = {
  at?: number;
  title: string;
  note?: string;
  href?: string;
  due?: number;
  value?: string;
  warning?: boolean;
};
export type ConnectionPanel = { shortcut?: boolean; name: string; href?: string; checkedAt: number; rows: ConnectionRow[] };
export interface Overview {
  apps?: { id: string; name: string; url?: string; latest?: number; volumes?: number }[];
  panels?: Record<string, ConnectionPanel>;
  history?: HistorySummary|null;
  mailDesk?: boolean;
  chatRoute?: string;
  inboxCount?: number;
  mailModel?: string | null;
  chatStatus?: "off" | "unselected" | "unavailable" | "untested" | "tested";
  reports: boolean;
  n8nPort?: number;
  schedule: { times: string[]; zone: string };
  services: (Service & { partial?: boolean; launchUrl?: string })[];
  samples: { at: number; up: Record<string, boolean> }[];
}
export interface LiveSnapshot {
  browserScope?: string;
  overview: Overview;
  generatedAt: number;
  digest: Digest | null;
  /** Logios is creating a briefing right now. */
  digestRunning: boolean;
  mails: Mail[];
  handled: HandledGroup[];
  mailTotalToday: number;
  /** Open conversations per bucket in Logios; the lists above are capped. */
  mailCounts: { needs: number; fyi: number };
  threads: Thread[];
  settledTotal: number;
  startedToday: number;
  usage: UsageDay[];
  projects: ProjectUsage[];
  machines: Machine[];
  subscriptions: Subscription[];
  sources: Record<SourceId, SourceState>;
  /** Scheduled messages for the chat, newest last. */
  feed?: FeedMessage[];
}

export interface MailDetail {
  messages: MailMessage[];
  summary?: string;
  brief?: string[];
  draft?: string;
}

export const json = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (res.status === 401) location.reload();
  if (!res.ok) {
    let message = `${res.status}`;
    try {
      message = ((await res.json()) as { error?: string }).error ?? message;
    } catch {
      /* not JSON */
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
};

export const post = <T>(path: string, body?: unknown) =>
  json<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  snapshot: (fresh = false) => json<LiveSnapshot>(fresh ? "/api/snapshot?fresh=1" : "/api/snapshot", { signal: AbortSignal.timeout(25000) }),
  mail: (id: string) => json<MailDetail>(`/api/mail/${id}`),
  /** Ask Logios to read the conversation. Slow (10 to 60 seconds). */
  brief: (id: string) => post<MailDetail>(`/api/mail/${id}/brief`),
  /** Refresh the briefing. */
  digest: () => post<Digest>("/api/digest"),
  /** Have Hermes write the reply now, optionally following an instruction or revising a draft. */
  writeDraft: (id: string, instruction?: string, current?: string) =>
    post<MailDetail>(`/api/mail/${id}/write`, { instruction, current }),
  /** Logios statuses: open (needs a response), waiting (on the other side), done. */
  setStatus: (ids: string[], status: "open" | "waiting" | "done") =>
    post<{ ok: boolean }>("/api/mail/status", { ids, status }),
  /** Hand a reply to Logios as a draft. Nothing is sent from the board. */
  saveDraft: (id: string, body: string) => post<{ ok: boolean; message?: string }>(`/api/mail/${id}/draft`, { body }),
  saveSubscriptions: (subscriptions: Subscription[]) =>
    json<{ ok: boolean }>("/api/subscriptions", { method: "PUT", body: JSON.stringify(subscriptions) }),
};

export type ChatEvent =
  | { type: "delta"; text: string }
  | { type: "activity"; label: string }
  | { type: "error"; message: string }
  /** Where the reply is right now: the first event of every connection, and the last. */
  | {
      type: "state" | "done";
      text?: string;
      activity?: string | null;
      mail?: import("./types").ChatMessage["mail"];
      done?: boolean;
      failed?: boolean;
      stopped?: boolean;
    };

/** The server no longer knows this reply (it restarted mid-reply, or the reply is too old). */
export class LostReply extends Error {}

/** Read one event stream. True when it carried the end of the reply. */
async function readEvents(res: Response, onEvent: (e: ChatEvent) => void) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let ended = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut: number;
    while ((cut = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const line = frame.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      let e: ChatEvent | { type: "beat" };
      try {
        e = JSON.parse(line.slice(6));
      } catch {
        continue; // partial frame
      }
      if (e.type === "beat") continue;
      if (e.type === "done" || (e.type === "state" && e.done)) ended = true;
      onEvent(e);
    }
  }
  return ended;
}

const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/**
 * Follow a named reply until it ends. The reply runs on the server whatever
 * happens to this connection, so a dropped stream (sleep, a network change, a
 * reload) just reconnects; each connection starts with the full state.
 */
export async function followReply(runId: string, onEvent: (e: ChatEvent) => void, first?: () => Promise<Response>) {
  let failures = 0;
  for (;;) {
    try {
      // The board may have accepted the POST even if the response was lost.
      // Reconnect by ID only. Never replay a photo, prompt or one-time approval.
      const open = first;
      first = undefined;
      const res = await (open ? open() : fetch(`/api/chat/runs/${encodeURIComponent(runId)}`));
      if (res.ok && res.body) {
        if (await readEvents(res, onEvent)) return;
        throw new Error("The reply stream ended early.");
      } else if (res.status === 404 && !open) {
        throw new LostReply("This reply was lost. Try again.");
      } else if (res.status === 409) {
        throw new LostReply("Access changed or the request expired. Ask again.");
      } else if (res.status < 500) {
        throw new LostReply(`The assistant did not answer (${res.status}).`);
      } else {
        throw new Error(`The assistant did not answer (${res.status}).`);
      }
    } catch (e) {
      if (e instanceof LostReply) throw e;
      // Back off on dropped connections and prematurely closed streams.
      if (++failures > 8) throw new Error("The assistant isn't reachable right now.");
    }
    await wait(Math.min(1000 * 2 ** failures, 15e3));
  }
}

/** Send a message to Hermes as a named reply and stream it. */
export function streamChat(
  text: string,
  runId: string,
  onEvent: (e: ChatEvent) => void,
  images?: string[],
  model?: string,
  previous?: string,
  confirm?: boolean,
) {
  return followReply(runId, onEvent, () =>
    fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // quiet: the board shows the end itself; the phone isn't told about it.
      body: JSON.stringify({ text, id: runId, previous, confirm, quiet: true, images, model: model || undefined }),
    }),
  );
}
