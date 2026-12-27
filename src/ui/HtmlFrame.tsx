import { createElement, useMemo, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { staticMarkup, type Content } from "./staticMarkup";

function render(node: Content, key: number): ReactNode {
  if (typeof node === "string") return node;
  return createElement(node.tag, { key }, ...node.children.map(render));
}

/** Display static reply text without giving model output a browser context. */
export default function HtmlFrame({
  html, title, pad = 0, maxHeight = 640, className,
}: {
  html: string;
  title: string;
  pad?: number;
  maxHeight?: number;
  className?: string;
}) {
  const content = useMemo(() => staticMarkup(html).map(render), [html]);
  return (
    <div
      role="group"
      aria-label={title}
      data-html-frame
      style={{ maxHeight, padding: pad }}
      className={cn(
        "overflow-auto text-[13px] leading-relaxed break-words text-t1 [&_h1]:text-lg [&_h2]:text-base [&_h3]:font-medium [&_p+p]:mt-2 [&_ul]:list-disc [&_ol]:list-decimal [&_li]:ml-5 [&_td]:p-1 [&_th]:p-1",
        className,
      )}
    >
      {content}
    </div>
  );
}
