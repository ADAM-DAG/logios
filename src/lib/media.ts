import { useSyncExternalStore } from "react";

/** Subscribe to a CSS media query. */
export function useMedia(query: string) {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", notify);
      return () => mq.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
  );
}

/** Phone layout: single column, bottom tab bar. */
export const usePhone = () => useMedia("(max-width: 640px)");
/** Wide enough to dock the chat beside the content instead of over it. */
export const useWide = () => useMedia("(min-width: 1100px)");
