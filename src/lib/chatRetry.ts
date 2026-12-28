import type { ChatMessage } from "./types";

export function chatRequest(model?: string, images?: string[], confirm?: boolean): NonNullable<ChatMessage["request"]> {
  if (confirm) return { kind: "approval" };
  if (images?.length) return { kind: "photo" };
  return { kind: "text", model: model ?? "" };
}

/** Match by run, since a scheduled message can arrive between a question and its reply.
 * Old conversations have no reliable record of attachments or one-time approvals. */
export function retryPlan(chat: ChatMessage[], replyId: string, model: string, grantedMailModel?: string) {
  const reply = chat.find((m) => m.id === replyId);
  if (reply?.role !== "hermes" || reply.streaming || !reply.runId) return;
  // Granting mail access resumes the latest question, even though its reply wasn't a failure.
  if (grantedMailModel) {
    if (reply.error || reply !== chat.at(-1) || reply.mail?.allow !== grantedMailModel) return;
  } else if (!reply.error) return;
  const mine = chat.find((m) => m.role === "me" && m.runId === reply.runId);
  if (!mine?.request) return;
  if (mine.request.kind === "photo" || mine.request.kind === "approval") return mine.request;
  if (mine.request.kind !== "text") return;
  if (mine.request.model !== model) return { kind: "changed" as const };
  const part = mine.parts.find((p) => p.type === "text");
  if (part?.text.trim()) return { kind: "text" as const, id: mine.id, text: part.text };
}
