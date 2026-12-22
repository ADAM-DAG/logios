import { Check, Copy } from "lucide-react";
import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { HtmlFrame, IconButton, Spinner } from "@/ui";

/**
 * A small, safe Markdown renderer for Hermes replies. No dependencies and no
 * raw HTML: everything becomes React elements, so nothing in a reply can run.
 *
 * `open` means the text is still streaming in: unclosed `**`, backticks and
 * code fences are treated as closed at the end, and half-arrived syntax at the
 * very end (a lone `#`, a table row without its separator yet) is held back
 * so raw syntax doesn't flash.
 *
 * Rich parts (see "Rich messages" in DESIGN.md): a `MEDIA:<path or url>` line
 * or a Markdown image `![alt](src)` shows the image; a fenced block marked
 * `html-render` is rendered in a sandboxed frame once it is complete.
 */

/* ---------------- Blocks ---------------- */

type Align = "left" | "center" | "right" | null;
interface ListItem {
  text: string;
  /** Indented content under the item: a nested list, a code block. */
  children?: Block[];
}
type Block =
  | { type: "p"; text: string }
  | { type: "h"; level: number; text: string }
  | { type: "code"; lang: string; code: string }
  | { type: "list"; ordered: boolean; start: number; items: ListItem[] }
  | { type: "quote"; blocks: Block[] }
  | { type: "hr" }
  | { type: "table"; head: string[]; align: Align[]; rows: string[][] }
  | { type: "media"; src: string; alt: string }
  | { type: "html"; html: string; done: boolean };

const MEDIA = /^\s*MEDIA:\s*(\S.*?)\s*$/;
const IMAGE_LINE = /^\s*!\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?\s*\)\s*$/;
export const HTML_LANG = "html-render";

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}>\s?/;
const ITEM = /^(\s*)([-*+]|(\d{1,9})[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const isTableRow = (line: string) => line.includes("|");
const indentOf = (s: string) => s.replace(/\t/g, "  ").length;

function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (s[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}

function startsBlock(line: string, next: string | undefined) {
  return (
    FENCE.test(line) ||
    MEDIA.test(line) ||
    IMAGE_LINE.test(line) ||
    HEADING.test(line) ||
    HR.test(line) ||
    QUOTE.test(line) ||
    ITEM.test(line) ||
    (isTableRow(line) && next !== undefined && TABLE_SEP.test(next) && next.includes("-"))
  );
}

function parseBlocks(lines: string[], open: boolean): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1];
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) body.push(lines[i++]);
      const done = i < lines.length;
      i++; // closing fence (or past the end while streaming)
      if ((fence[2] ?? "").toLowerCase() === HTML_LANG) out.push({ type: "html", html: body.join("\n"), done: done || !open });
      else out.push({ type: "code", lang: fence[2] ?? "", code: body.join("\n") });
      continue;
    }

    const media = MEDIA.exec(line) ?? IMAGE_LINE.exec(line);
    if (media) {
      const isMedia = media.length === 2;
      out.push({ type: "media", src: isMedia ? media[1] : media[2], alt: isMedia ? "" : media[1] });
      i++;
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      out.push({ type: "h", level: heading[1].length, text: heading[2] });
      i++;
      continue;
    }

    if (HR.test(line)) {
      out.push({ type: "hr" });
      i++;
      continue;
    }

    if (QUOTE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && lines[i].trim() && QUOTE.test(lines[i])) inner.push(lines[i++].replace(QUOTE, ""));
      out.push({ type: "quote", blocks: parseBlocks(inner, open && i >= lines.length) });
      continue;
    }

    if (ITEM.test(line)) {
      i = parseList(lines, i, out, open);
      continue;
    }

    if (isTableRow(line) && lines[i + 1] !== undefined && TABLE_SEP.test(lines[i + 1]) && lines[i + 1].includes("-")) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]).map((c): Align => {
        const l = c.startsWith(":");
        const r = c.endsWith(":");
        return l && r ? "center" : r ? "right" : l ? "left" : null;
      });
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && isTableRow(lines[i])) rows.push(splitRow(lines[i++]));
      out.push({ type: "table", head, align, rows });
      continue;
    }

    // Paragraph: runs until a blank line or the start of another block.
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && (para.length === 0 || !startsBlock(lines[i], lines[i + 1]))) {
      para.push(lines[i++]);
    }
    // While streaming, hold back a table header row whose separator hasn't arrived.
    if (open && i >= lines.length) while (para.length && para[para.length - 1].trim().startsWith("|")) para.pop();
    if (para.length) out.push({ type: "p", text: para.join("\n") });
  }
  return out;
}

function parseList(lines: string[], start: number, out: Block[], open: boolean): number {
  const first = ITEM.exec(lines[start])!;
  const base = indentOf(first[1]);
  const ordered = first[3] !== undefined;
  const list: Extract<Block, { type: "list" }> = {
    type: "list",
    ordered,
    start: ordered ? Number(first[3]) : 1,
    items: [],
  };
  let i = start;
  let nested: string[] = [];
  const flushNested = () => {
    const item = list.items[list.items.length - 1];
    while (nested.length && !nested[nested.length - 1].trim()) nested.pop();
    if (item && nested.length) {
      const cut = Math.min(...nested.filter((l) => l.trim()).map((l) => indentOf(l.match(/^\s*/)![0])));
      const blocks = parseBlocks(
        nested.map((l) => l.replace(/\t/g, "  ").slice(cut)),
        open && i >= lines.length,
      );
      if (blocks.length) item.children = blocks;
    }
    nested = [];
  };

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // A blank line ends the list unless another item (or nested content) follows.
      const next = lines.slice(i + 1).find((l) => l.trim());
      if (next === undefined) break;
      const m = ITEM.exec(next);
      if ((m && indentOf(m[1]) >= base && (m[3] !== undefined) === ordered) || (indentOf(next.match(/^\s*/)![0]) > base && !m)) {
        if (nested.length) nested.push("");
        i++;
        continue;
      }
      break;
    }
    const m = ITEM.exec(line);
    const indent = indentOf(line.match(/^\s*/)![0]);
    if (m && indentOf(m[1]) <= base + 1) {
      if ((m[3] !== undefined) !== ordered) break;
      flushNested();
      list.items.push({ text: m[4] });
      i++;
      continue;
    }
    if (m || indent > base) {
      nested.push(line);
      i++;
      continue;
    }
    // Lazy continuation of the last item's text.
    if (startsBlock(line, lines[i + 1])) break;
    if (nested.length) nested.push(line);
    else list.items[list.items.length - 1].text += "\n" + line;
    i++;
  }
  flushNested();
  out.push(list);
  return i;
}

/* ---------------- Inline ---------------- */

const SAFE_URL = /^(https?:\/\/|mailto:)/i;
const AUTOLINK = /^https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]*_]/;
const PUNCT = /[\\`*_{}[\]()#+\-.!|~<>]/;
const alnum = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
const space = (c: string | undefined) => c === undefined || /\s/.test(c);

function Link({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="break-words text-t1 underline decoration-white/30 underline-offset-[3px] transition-colors duration-150 hover:decoration-white/70"
    >
      {children}
    </a>
  );
}

/** Find the closing delimiter `d` for an emphasis run starting at `from`. */
function findClose(src: string, d: string, from: number) {
  for (let j = from; j < src.length; j++) {
    const c = src[j];
    if (c === "\\") {
      j++;
      continue;
    }
    if (c === "`") {
      // Skip code spans: emphasis never closes inside them.
      const run = /^`+/.exec(src.slice(j))![0];
      const end = src.indexOf(run, j + run.length);
      if (end === -1) return -1;
      j = end + run.length - 1;
      continue;
    }
    if (src.startsWith(d, j) && !space(src[j - 1])) {
      const after = src[j + d.length];
      // `*` inside `**`: skip the pair so `*a **b** c*` works.
      if (d.length === 1 && after === d) {
        j++;
        continue;
      }
      if (d[0] === "_" && alnum(after)) continue;
      return j;
    }
  }
  return -1;
}

function parseInline(src: string, open: boolean, key = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let buf = "";
  let n = 0;
  const flush = () => {
    if (!buf) return;
    // Single newlines inside a paragraph are line breaks, the way people write in chat.
    const lines = buf.split("\n");
    lines.forEach((l, idx) => {
      if (idx > 0) out.push(<br key={`${key}-br${n++}`} />);
      if (l) out.push(l);
    });
    buf = "";
  };
  const push = (node: ReactNode) => {
    flush();
    out.push(<Fragment key={`${key}-${n++}`}>{node}</Fragment>);
  };

  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const rest = src.slice(i);

    if (c === "\\" && PUNCT.test(src[i + 1] ?? "")) {
      buf += src[i + 1];
      i += 2;
      continue;
    }

    if (c === "`") {
      const run = /^`+/.exec(rest)![0];
      const end = src.indexOf(run, i + run.length);
      if (end !== -1 || open) {
        const code = src.slice(i + run.length, end === -1 ? undefined : end).replace(/^ (.+) $/, "$1");
        if (code) push(<code className="rounded-[5px] bg-fill px-[5px] py-px font-mono text-xs text-t1 [overflow-wrap:anywhere]">{code}</code>);
        i = end === -1 ? src.length : end + run.length;
        continue;
      }
    }

    if ((c === "*" || c === "_" || c === "~") && !(c === "_" && alnum(src[i - 1]))) {
      const run = new RegExp(`^\\${c}+`).exec(rest)![0];
      const len = c === "~" ? (run.length >= 2 ? 2 : 0) : Math.min(run.length, 3);
      if (len > 0 && !space(src[i + len])) {
        const d = c.repeat(len);
        const close = findClose(src, d, i + len);
        if (close !== -1 || (open && src.slice(i + len).trim())) {
          const inner = src.slice(i + len, close === -1 ? undefined : close);
          const kids = parseInline(inner, open && close === -1, `${key}-${n}`);
          const el =
            c === "~" ? (
              <s className="text-t3">{kids}</s>
            ) : len === 3 ? (
              <strong className="font-semibold">
                <em>{kids}</em>
              </strong>
            ) : len === 2 ? (
              <strong className="font-semibold">{kids}</strong>
            ) : (
              <em>{kids}</em>
            );
          push(el);
          i = close === -1 ? src.length : close + len;
          continue;
        }
      }
      // Not emphasis: keep the whole run literal so `**` doesn't get split oddly.
      buf += run;
      i += run.length;
      continue;
    }

    if (c === "!" && src[i + 1] === "[") {
      const m = /^!\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?\s*\)/.exec(rest);
      if (m) {
        push(<ChatImage src={m[2]} alt={m[1]} />);
        i += m[0].length;
        continue;
      }
    }

    if (c === "[") {
      const m = /^\[([^\]\n]*)\]\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)/.exec(rest);
      if (m) {
        const href = m[2];
        const label = parseInline(m[1] || href, false, `${key}-${n}`);
        push(SAFE_URL.test(href) ? <Link href={href}>{label}</Link> : <>{label}</>);
        i += m[0].length;
        continue;
      }
      // Half-arrived link at the end of a stream: show just its text.
      const partial = open ? /^\[([^\]\n]*)(\]\([^)\n]*)?$/.exec(rest) : null;
      if (partial) {
        push(<span className="text-t1 underline decoration-white/30 underline-offset-[3px]">{partial[1]}</span>);
        i = src.length;
        continue;
      }
    }

    if (c === "<") {
      const m = /^<((?:https?:\/\/|mailto:)[^\s>]+)>/i.exec(rest);
      if (m) {
        push(<Link href={m[1]}>{m[1]}</Link>);
        i += m[0].length;
        continue;
      }
    }

    if ((c === "h" || c === "H") && !alnum(src[i - 1])) {
      const m = AUTOLINK.exec(rest);
      if (m) {
        push(<Link href={m[0]}>{m[0]}</Link>);
        i += m[0].length;
        continue;
      }
    }

    buf += c;
    i++;
  }
  flush();
  return out;
}

/* ---------------- Rich parts ---------------- */

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i;

/** Where the browser can load a `MEDIA:` reference from, or null if it can't. */
export function mediaUrl(ref: string): string | null {
  const r = ref.trim().replace(/^file:\/\//, "").replace(/^["'`]|["'`]$/g, "");
  if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(r)) return r;
  if (r.startsWith("/api/media/")) return r;
  if (/^https:\/\//i.test(r)) return r;
  if (r.startsWith("/") && IMAGE_EXT.test(r)) return `/api/media/file?path=${encodeURIComponent(r)}`;
  return null;
}

/** An image in a message. Opens full size; says so plainly when it can't load. */
export function ChatImage({ src, alt }: { src: string; alt?: string }) {
  const url = mediaUrl(src);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  if (!url || failed) {
    const name = src.split(/[\\/]/).pop() || src;
    return (
      <span className="block text-xs text-t3" data-media-missing>
        {url ? "Image not available" : `Attachment ${name.slice(0, 60)}`}
      </span>
    );
  }
  const img = (
    <img
      src={url}
      alt={alt ?? ""}
      loading="lazy"
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
      className={cn(
        "block h-auto max-h-[560px] w-auto max-w-full rounded-lg border border-line transition-opacity duration-200",
        loaded ? "opacity-100" : "min-h-24 opacity-0",
      )}
    />
  );
  return (
    <span className="block w-fit max-w-full" data-media>
      {url.startsWith("data:") ? (
        img
      ) : (
        <a href={url} target="_blank" rel="noreferrer" aria-label={alt || "Open image"} className="block rounded-lg">
          {img}
        </a>
      )}
    </span>
  );
}

function HtmlBlock({ html, done }: { html: string; done: boolean }) {
  if (!done) {
    return (
      <div className="flex h-9 items-center gap-2 text-xs text-t3" role="status">
        <Spinner size={11} />
        Writing HTML
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-card" data-md="html">
      <HtmlFrame html={html} title="HTML from Hermes" pad={12} maxHeight={640} />
    </div>
  );
}

/* ---------------- Render ---------------- */

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1400);
    });
  };
  return (
    <div className="group/code relative" data-md="code">
      <pre
        className="overflow-x-auto rounded-lg border border-line bg-raise-2 px-3 py-2.5 font-mono text-xs leading-[1.65] text-t1 [tab-size:2]"
        aria-label={lang ? `${lang} code` : "Code"}
      >
        <code>{code}</code>
      </pre>
      <div className="absolute right-px top-px rounded-[9px] bg-raise-2 p-[3px] opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover/code:opacity-100 [@media(hover:none)]:opacity-100">
        <IconButton label={copied ? "Copied" : "Copy"} onClick={copy} className="size-7" data-copy>
          {copied ? <Check size={14} strokeWidth={1.75} /> : <Copy size={14} strokeWidth={1.5} />}
        </IconButton>
      </div>
    </div>
  );
}

function Table({ block, open, k }: { block: Extract<Block, { type: "table" }>; open: boolean; k: string }) {
  const cols = block.head.length;
  const align = (i: number) =>
    block.align[i] === "right" ? "text-right" : block.align[i] === "center" ? "text-center" : "text-left";
  return (
    <div className="overflow-x-auto rounded-lg border border-line" data-md="table">
      <table className="min-w-full border-collapse text-sm tabular-nums">
        <thead>
          <tr>
            {block.head.map((h, i) => (
              <th key={i} className={cn("whitespace-nowrap px-3 py-1.5 font-medium text-t2", align(i))}>
                {parseInline(h, false, `${k}-h${i}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, r) => (
            <tr key={r} className="border-t border-line">
              {Array.from({ length: cols }, (_, i) => (
                <td
                  key={i}
                  // Short cells stay on one line (the table scrolls instead); long ones wrap.
                  className={cn(
                    "px-3 py-1.5 align-top text-t1",
                    (row[i] ?? "").length <= 32 ? "whitespace-nowrap" : "min-w-[12rem]",
                    align(i),
                  )}
                >
                  {parseInline(row[i] ?? "", open && r === block.rows.length - 1, `${k}-${r}-${i}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ListView({
  block,
  open,
  tail,
  k,
}: {
  block: Extract<Block, { type: "list" }>;
  open: boolean;
  tail?: ReactNode;
  k: string;
}) {
  const Tag = block.ordered ? "ol" : "ul";
  const last = block.items.length - 1;
  return (
    <Tag
      start={block.ordered && block.start !== 1 ? block.start : undefined}
      className={cn(
        "space-y-1 pl-[1.35em] marker:text-t3",
        block.ordered ? "list-decimal marker:tabular-nums" : "list-disc",
      )}
    >
      {block.items.map((item, i) => (
        <li key={i} className="pl-0.5">
          {parseInline(item.text, open && i === last && !item.children, `${k}-${i}`)}
          {i === last && !item.children ? tail : null}
          {item.children && (
            <div className="mt-1.5">
              <Blocks blocks={item.children} open={open && i === last} tail={i === last ? tail : undefined} k={`${k}-${i}-`} />
            </div>
          )}
        </li>
      ))}
    </Tag>
  );
}

function renderBlock(block: Block, k: string, open: boolean, tail?: ReactNode): ReactNode {
  switch (block.type) {
    case "p":
      return (
        <p className="text-pretty [overflow-wrap:anywhere]">
          {parseInline(block.text, open, k)}
          {tail}
        </p>
      );
    case "h":
      return (
        <p role="heading" aria-level={block.level} className={cn("font-medium text-t1", block.level <= 3 ? "text-base" : "text-sm")}>
          {parseInline(block.text, open, k)}
          {tail}
        </p>
      );
    case "code":
      return <CodeBlock code={block.code} lang={block.lang} />;
    case "list":
      return <ListView block={block} open={open} k={k} tail={tail} />;
    case "quote":
      return (
        <blockquote className="border-l-2 border-line-2 pl-3 text-t2">
          <Blocks blocks={block.blocks} open={open} tail={tail} k={k} />
        </blockquote>
      );
    case "hr":
      return <hr className="my-1 border-0 border-t border-line" />;
    case "table":
      return <Table block={block} open={open} k={k} />;
    case "media":
      return <ChatImage src={block.src} alt={block.alt} />;
    case "html":
      return <HtmlBlock html={block.html} done={block.done} />;
  }
}

function gap(prev: Block | undefined, cur: Block) {
  if (!prev) return undefined;
  if (cur.type === "h") return "mt-5";
  if (prev.type === "h") return "mt-1.5";
  if (cur.type === "hr" || prev.type === "hr") return "mt-4";
  return "mt-3";
}

function Blocks({ blocks, open, tail, k }: { blocks: Block[]; open: boolean; tail?: ReactNode; k: string }) {
  const last = blocks.length - 1;
  return (
    <>
      {blocks.map((b, i) => {
        const tailHere = i === last && (b.type === "p" || b.type === "h" || b.type === "list" || b.type === "quote");
        return (
          <div key={`${k}${i}`} className={gap(blocks[i - 1], b)}>
            {renderBlock(b, `${k}${i}`, open && i === last, tailHere ? tail : undefined)}
          </div>
        );
      })}
    </>
  );
}

export function parseMarkdown(text: string, open = false): Block[] {
  let lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (open && lines.length) {
    // Hold back syntax that is only half there: a lone "#", "-", "1." or "``".
    const lastLine = lines[lines.length - 1].trim();
    if (/^(#{1,6}|[-*+]|\d{1,9}[.)]?|`{1,2}|~{1,2}|>)$/.test(lastLine)) lines = lines.slice(0, -1);
  }
  return parseBlocks(lines, open);
}

/**
 * Render Markdown. `open` while it is still streaming; `tail` is placed right
 * after the last word (the streaming caret).
 */
export const Markdown = memo(function Markdown({
  text,
  open = false,
  tail,
  className,
}: {
  text: string;
  open?: boolean;
  tail?: ReactNode;
  className?: string;
}) {
  const blocks = useMemo(() => parseMarkdown(text, open), [text, open]);
  return (
    <div className={cn("min-w-0 text-sm leading-relaxed text-t1", className)} data-md>
      <Blocks blocks={blocks} open={open} tail={tail} k="b" />
    </div>
  );
});
