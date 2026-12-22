import type { Store } from "./store";
import type { ChatPart } from "./types";
export function replyTo(_text: string, _store: Store): ChatPart[] {
  return [
    { type: "text", text: "The server is offline. Reconnect and try again." },
  ];
}
