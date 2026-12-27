import { createElement, useMemo, useState, type ReactNode } from "react";
import { parseDocument } from "htmlparser2";
import { Download, Paperclip } from "lucide-react";
import { json } from "@/lib/api";
import { Button } from "@/ui";
import "./mail.css";

export type MailFile = {
  name: string;
  size: number;
  hash?: string;
  upload?: File;
};
export type MailContent = {
  files?: MailFile[];
  html?: string;
  body?: string;
  partial?: boolean;
  to?: string;
  cc?: string;
  bcc?: string;
  reply?: string;
};
export function fileSize(n: number) {
  return n >= 1048576
    ? (n / 1048576).toFixed(1) + " MB"
    : n >= 1024
      ? Math.ceil(n / 1024) + " KB"
      : n + " B";
}
export const addresses = (s = "") =>
  s
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
export function replyOthers(
  row: MailContent & { address: string; mailbox: string },
) {
  const seen = new Set(
    [row.mailbox, ...addresses(row.reply || row.address)].map((s) =>
      s.toLowerCase(),
    ),
  );
  return [...addresses(row.to), ...addresses(row.cc)]
    .filter((addr) => {
      const key = addr.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join(", ");
}
const allowed = new Set(
  "p b strong i em s u del blockquote pre code h1 h2 h3 h4 h5 h6 div ul ol li table tr td th thead tbody tfoot sup sub small".split(
    " ",
  ),
);
// Parse without creating browser nodes or making network requests. Build fresh
// React elements with no sender attributes, styles, remote images or forms.
function formatted(html: string) {
  const root = parseDocument(html);
  let count = 0;
  function render(nodes: typeof root.children, depth: number): ReactNode {
    if (depth > 45 || count > 12000) throw Error();
    return nodes.map((node, key): ReactNode => {
      count++;
      if (node.type === "text") return node.data;
      if (
        node.type !== "tag" ||
        [
          "head",
          "form",
          "svg",
          "math",
          "object",
          "iframe",
          "template",
          "noscript",
        ].includes(node.name)
      )
        return null;
      if (node.name === "br" || node.name === "hr")
        return createElement(node.name, { key });
      const children = render(node.children, depth + 1);
      if (node.name === "a") {
        try {
          const url = new URL(node.attribs.href);
          if (
            ["http:", "https:"].includes(url.protocol) &&
            !url.username &&
            !url.password
          )
            return (
              <a
                key={key}
                href={url.href}
                title={url.href}
                rel="noreferrer noopener"
                target="_blank"
              >
                {children}
              </a>
            );
        } catch {
          /* Leave the label as text. */
        }
      }
      return createElement(
        allowed.has(node.name) ? node.name : "span",
        { key },
        children,
      );
    });
  }
  try {
    return render(root.children, 0);
  } catch {
    return null;
  }
}
export function Body({
  item,
  plain,
  source,
}: {
  item: MailContent & { id?: string };
  plain: string;
  source?: string;
}) {
  const [full, set] = useState<MailContent>();
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [raw, toggle] = useState(false);
  const message = full ?? item;
  const html = useMemo(
    () => (message.html ? formatted(message.html) : null),
    [message.html],
  );
  async function load() {
    if (!source) return;
    wait(true);
    try {
      set(await json<MailContent>(source));
      warn("");
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="text-sm text-t2 break-all mb-4 space-y-0.5">
        {source && message.to && <div>To · {message.to}</div>}
        {message.cc && <div>Cc · {message.cc}</div>}
        {!source && message.bcc && <div>Bcc · {message.bcc}</div>}
      </div>
      {html && !raw ? (
        <div className="mail-text overflow-x-auto">{html}</div>
      ) : (
        <div className="whitespace-pre-wrap break-words leading-relaxed">
          {message.body || plain}
        </div>
      )}
      {html && (
        <button
          className="mt-4 text-xs text-t2 hover:text-t1"
          onClick={() => toggle(!raw)}
        >
          {raw ? "Show formatting" : "Show plain text"}
        </button>
      )}
      {message.partial ? (
        <div className="mt-5">
          <Button disabled={busy} onClick={() => void load()}>
            <Paperclip size={14} />
            {busy ? "Loading…" : "Load full message and attachments"}
          </Button>
          {error && (
            <p role="alert" className="text-warn mt-2">
              {error}
            </p>
          )}
        </div>
      ) : (
        !!message.files?.length && (
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            {message.files.map((file, i) => (
              <a
                key={i}
                className="min-w-0 flex items-center gap-3 p-3 border border-line rounded-lg bg-card hover:bg-card-hover"
                download={file.name}
                href={
                  source
                    ? source +
                      "&file=" +
                      i +
                      "&name=" +
                      encodeURIComponent(file.name)
                    : "/api/mail/files/" + item.id + "/" + i
                }
              >
                <Paperclip size={16} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{file.name}</span>
                  <span className="text-t2 text-xs">{fileSize(file.size)}</span>
                </span>
                <Download size={15} />
              </a>
            ))}
          </div>
        )
      )}
    </>
  );
}
