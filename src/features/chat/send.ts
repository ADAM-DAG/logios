import { create } from "zustand";
import { retryPlan } from "@/lib/chatRetry";
import type { ChatMessage } from "@/lib/types";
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
  s.hermesTyping || s.chat.some((m) => m.streaming);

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
  const items = useQueue.getState().items;
  if (draining || !items.length || isBusy(s)) return;
  const [next, ...rest] = items;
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

/** Only approve the completed review that is still on screen. */
export function approveReview(message: ChatMessage) {
  const state = useStore.getState();
  if (state.chat.at(-1) !== message || message.role !== "hermes" || !message.runId ||
      !message.mail?.confirm || message.error || isBusy(state)) return;
  state.sendChat(message.mail.statusAction ?? "Allow once", undefined, "", true);
}

/** Re-send only the original text request, removing its pair by run ID. */
export function retry(replyId: string, grantedMailModel?: string) {
  const { chat, model, live } = useStore.getState();
  const request = retryPlan(chat, replyId, model, grantedMailModel);
  if (!live || request?.kind !== "text") return false;
  useStore.setState({ chat: chat.filter((m) => m.id !== replyId && m.id !== request.id) });
  send(request.text);
  return true;
}

// Send the next queued message whenever Hermes finishes a reply.
useStore.subscribe(drain);
