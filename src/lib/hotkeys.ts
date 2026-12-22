import { useEffect, useRef } from "react";

const isTyping = (el: Element | null) =>
  !!el &&
  (el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    (el as HTMLElement).isContentEditable ||
    el.getAttribute("role") === "combobox");

/**
 * Bind keyboard shortcuts while a component is mounted.
 *
 *   useHotkeys({ "mod+k": openPalette, e: archive, j: next, Escape: close })
 *
 * "mod" is ⌘ on Mac and Ctrl elsewhere. Plain keys are ignored while the user
 * is typing in a field; combos with mod always fire.
 */
export function useHotkeys(map: Record<string, (e: KeyboardEvent) => void>, enabled = true) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const combo = `${mod ? "mod+" : ""}${e.shiftKey && key.length > 1 ? "shift+" : ""}${key}`;
      const handler = ref.current[combo];
      if (!handler) return;
      if (!mod && key !== "Escape" && isTyping(document.activeElement)) return;
      if (!mod && e.altKey) return;
      handler(e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
