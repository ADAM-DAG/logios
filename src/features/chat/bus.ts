/**
 * Tiny bridge so other surfaces (the command palette) can put text in the
 * chat composer or focus it without the store having to know about DOM focus.
 */
const EVENT = "hermes:composer";

export interface ComposerRequest {
  /** Replace the composer text with this. Omit to only focus. */
  text?: string;
}

export function focusComposer(request: ComposerRequest = {}) {
  window.dispatchEvent(new CustomEvent<ComposerRequest>(EVENT, { detail: request }));
}

export function onComposerRequest(handler: (request: ComposerRequest) => void) {
  const listener = (e: Event) => handler((e as CustomEvent<ComposerRequest>).detail ?? {});
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

/** Phrases Hermes understands (see src/lib/hermes.ts). Shared by chips, slash menu and palette. */
export const prompts = {
  triage: "Triage my inbox",
  running: "What's running?",
  settle: "Settle finished threads",
  limits: "How much is left?",
  thread: "New thread in my project: ",
} as const;

export const inboxPrompts = [
  { name: "inbox", label: "Check inboxes", text: "What needs me in my inboxes?" },
  { name: "today", label: "Today’s mail", text: "Summarize today’s email across all inboxes." },
  { name: "draft", label: "Draft replies", text: "Draft replies for the mail that needs me." },
] as const;

export const livePrompts = [
  { name: "machines", label: "Machine stats", text: "Check live stats for my Mac and Linux server." },
  { name: "tasks", label: "Open tasks", text: "Show my open tasks." },
  { name: "services", label: "Service health", text: "Check my connected services." },
  { name: "plan", label: "Plan my day", text: "Help me plan my day. Start by asking about my priorities." },
  { name: "summarize", label: "Summarize text", text: "I will paste text next. Summarize it in three bullets." },
  { name: "server", label: "Server checklist", text: "Give me a checklist for maintaining a home server." },
  { name: "reply", label: "Draft a reply", text: "Help me write a reply. Ask for the details you need." },
] as const;
