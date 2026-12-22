import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";

/**
 * HTML that Hermes wrote, shown in a sandboxed frame.
 *
 * The frame gets `sandbox="allow-scripts"` without `allow-same-origin`, so it
 * runs with an opaque origin: no cookies, no storage, no access to the board's
 * page, and the server refuses writes from it (see the Origin check in
 * server/index.mjs). A CSP on top blocks fetch/XHR/WebSocket, forms and
 * nested frames. Images and fonts may load (the board's own `/api/media/…`,
 * data: and https:). The only thing the frame can tell the page is its
 * height, through a message the page checks came from this frame.
 */

const TOKENS = `:root{color-scheme:dark;--bg:#000;--card:#101010;--raise:#131313;--raise-2:#1c1c1c;
--line:rgb(255 255 255 / .08);--line-2:rgb(255 255 255 / .14);--fill:rgb(255 255 255 / .08);--fill-2:rgb(255 255 255 / .13);
--t1:rgb(255 255 255 / .94);--t2:rgb(255 255 255 / .62);--t3:rgb(255 255 255 / .4);--t4:rgb(255 255 255 / .24);
--ok:#2fbf4a;--warn:#fbb315;--bad:#f0524f;
--font:-apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",system-ui,sans-serif;--mono:ui-monospace,"SF Mono",SFMono-Regular,Menlo,monospace}
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;background:transparent;color:var(--t1);font:13px/1.5 var(--font);letter-spacing:-.006em;-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%}
img,svg,video,canvas{max-width:100%;height:auto}
img{display:block}
a{color:var(--t1);text-decoration-color:rgb(255 255 255 / .3);text-underline-offset:3px}
table{border-collapse:collapse}`;

function documentFor(html: string, id: string, pad: number) {
  const origin = window.location.origin;
  const csp = [
    "default-src 'none'",
    "script-src 'unsafe-inline' https:",
    "style-src 'unsafe-inline' https:",
    `img-src ${origin} data: blob: https:`,
    `media-src ${origin} data: blob: https:`,
    "font-src data: https:",
    "connect-src 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "worker-src 'none'",
  ].join("; ");
  // Reports the content's height; the page sizes the frame to it.
  const sizer = `(function(){var last=0;function send(){var h=Math.ceil(document.documentElement.getBoundingClientRect().height);if(h!==last){last=h;parent.postMessage({logiosFrame:${JSON.stringify(id)},height:h},"*")}}
new ResizeObserver(send).observe(document.documentElement);addEventListener("load",send);document.addEventListener("load",send,true);send()})();`;
  const body = html.replace(/^\s*<!doctype[^>]*>/i, "");
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"><style>${TOKENS}body{padding:${pad}px}</style></head><body>${body}<script>${sizer}</script></body></html>`;
}

export function HtmlFrame({
  html,
  title,
  pad = 0,
  maxHeight = 720,
  className,
}: {
  html: string;
  /** For screen readers. */
  title: string;
  /** Padding inside the frame, px. */
  pad?: number;
  /** Taller content scrolls inside the frame. */
  maxHeight?: number;
  className?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  const srcDoc = useMemo(() => documentFor(html, id, pad), [html, id, pad]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow) return;
      const d = e.data as { logiosFrame?: string; height?: unknown };
      if (d?.logiosFrame !== id || typeof d.height !== "number" || !Number.isFinite(d.height)) return;
      setHeight(Math.max(0, Math.min(4000, d.height)));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [id]);

  return (
    <iframe
      ref={ref}
      title={title}
      srcDoc={srcDoc}
      sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      loading="lazy"
      data-html-frame
      style={{ height: height === null ? 48 : Math.min(height, maxHeight) }}
      className={cn(
        "block w-full border-0 bg-transparent transition-opacity duration-200",
        height === null ? "opacity-0" : "opacity-100",
        className,
      )}
    />
  );
}
