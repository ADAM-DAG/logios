import type { LiveSnapshot } from "./api";
import type { ChatMessage } from "./types";
export type Snapshot = Pick<
  LiveSnapshot,
  | "mails"
  | "handled"
  | "mailTotalToday"
  | "threads"
  | "settledTotal"
  | "startedToday"
  | "usage"
  | "projects"
  | "subscriptions"
  | "machines"
  | "digest"
> & { chat: ChatMessage[] };
export function createSnapshot(): Snapshot {
  return {
    mails: [],
    handled: [],
    mailTotalToday: 0,
    threads: [],
    settledTotal: 0,
    startedToday: 0,
    usage: [],
    projects: [],
    subscriptions: [],
    machines: [],
    digest: null,
    chat: [],
  };
}
