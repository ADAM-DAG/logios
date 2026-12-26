import { create } from "zustand";
import { useStore, type Store } from "@/lib/store";

/**
 * Messages written while Hermes is still replying wait here and go out, in
 * order, as the next turns once the reply is done. Sending two at once would
 * interleave two streams in one conversation.
 */
export interface Queued {
  images?: string[];
  model: string;
  id: string;
  text: string;
  at: number;
}

export const useQueue = create<{ items: Queued[] }>(() => ({ items: [] }));

/** Hermes is still answering the last message. */
export const isBusy = (s: Pick<Store, "hermesTyping" | "chat">) =>
  s.hermesTyping || s.chat.slice(-12).some((m) => m.streaming);

/** Send now, or queue behind the reply in progress. */
export function send(text: string, images?: string[], photoModel?: string) {
  const trimmed = text.trim();
  if (!trimmed) return;
  useQueue.setState((q) => ({
    items: [
      ...q.items,
      {
        id: Math.random().toString(36).slice(2, 9),
        text: trimmed,
        images,
        model: images?.length ? (photoModel ?? "") : useStore.getState().model,
        at: Date.now(),
      },
    ],
  }));
  useStore.getState().setChatOpen(true);
  drain();
}

let draining = false;
function drain() {
  const s = useStore.getState();
  if (draining || isBusy(s)) return;
  const [next, ...rest] = useQueue.getState().items;
  if (!next) return;
  draining = true;
  useQueue.setState({ items: rest });
  s.sendChat(next.text, next.images, next.model);
  draining = false;
}

export function unqueue(id: string) {
  useQueue.setState((q) => ({ items: q.items.filter((x) => x.id !== id) }));
}

/** Start a new conversation (live mode): drops queued messages too. */
export function newConversation() {
  useQueue.setState({ items: [] });
  useStore.getState().clearChat();
}

/**
 * Re-send the message that led to a failed reply. The failed pair is taken
 * out first, so the conversation reads as if it went through the first time.
 */
export function retry(failedId: string) {
  const { chat } = useStore.getState();
  const at = chat.findIndex((m) => m.id === failedId);
  if (at === -1) return;
  let mine = at - 1;
  while (mine >= 0 && chat[mine].role !== "me") mine--;
  const part = mine >= 0 ? chat[mine].parts.find((p) => p.type === "text") : undefined;
  if (!part || part.type !== "text") return;
  const drop = new Set([failedId, ...(mine === at - 1 ? [chat[mine].id] : [])]);
  useStore.setState({ chat: chat.filter((m) => !drop.has(m.id)) });
  send(part.text);
}

// Send the next queued message whenever Hermes finishes a reply.
useStore.subscribe(drain);
