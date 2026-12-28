import { createContext } from "react";
import { json } from "@/lib/api";
import type { Row, Workspace } from "./MailDesk";

export function statusPatch(event: Event) {
  const { ids, state } = (event as CustomEvent<{ ids: string[]; state: string }>).detail;
  const changed = new Set(ids);
  return (rows: Row[]) => rows.map((row) => (changed.has(row.id) ? { ...row, state } : row));
}

// One in-memory inbox per signed-in app. Show it immediately on tab return,
// revalidate in the background and share reads with hover and draft review.
export class MailSession {
  private data?: Workspace;
  private listeners = new Set<() => void>();
  private pending?: Promise<Workspace>;
  private patches: Array<(rows: Row[]) => Row[]> = [];

  snapshot = () => this.data;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  private publish(data: Workspace) {
    this.data = data;
    this.listeners.forEach((fn) => fn());
  }
  statusChanged = (event: Event) => {
    const patch = statusPatch(event);
    // The server reads statuses before waiting for IMAP. Replay writes that
    // finished during that wait so a late response can't undo them.
    if (this.pending) this.patches.push(patch);
    if (this.data) this.publish({ ...this.data, rows: patch(this.data.rows) });
  };
  setGroups(groups: Workspace["groups"]) {
    this.pending = undefined;
    this.patches = [];
    if (this.data) this.publish({ ...this.data, groups });
  }
  load(mode: "read" | "changed" | "fresh" = "read") {
    if (this.pending && mode === "read") return this.pending;
    this.patches = [];
    const query = mode === "fresh" ? "fresh=1" : "account=&folder=&offset=0";
    const request = json<Workspace>("/api/mail/workspace?" + query)
      .then((data) => {
        if (this.pending === request) {
          for (const patch of this.patches) data.rows = patch(data.rows);
          this.publish(data);
        }
        return this.data ?? data;
      })
      .finally(() => {
        if (this.pending === request) {
          this.pending = undefined;
          this.patches = [];
        }
      });
    this.pending = request;
    return request;
  }
}
export const MailContext = createContext<MailSession | null>(null);
