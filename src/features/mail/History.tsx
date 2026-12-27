import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Paperclip,
  Search,
  RefreshCw,
} from "lucide-react";
import { Button, Card, IconButton } from "@/ui";
import { usePhone } from "@/lib/media";
import { settings } from "@/lib/services";
import type { MailMessage } from "@/lib/types";
import { Conversation } from "./Conversation";

// Keep unsaved edits when the reader unmounts while switching between threads.
const pending = new Map<string, string>();
const labels = {
  open: "Open",
  waiting: "Waiting",
  done: "Done",
  spam: "Spam",
  draft: "Draft",
};
type Row = {
  id: string;
  number: number;
  stamp: number;
  subject: string;
  mailbox: string;
  label: string;
  customer: string;
  status: keyof typeof labels;
  original: keyof typeof labels;
};
type Thread = Row & {
  messages: MailMessage[];
  files: { id: string; name: string; size: number; missing: number }[];
  canReply: boolean;
  draft?: string;
};
type Results = { items: Row[]; total: number; mailboxes: string[] };
const field =
  "bg-bg border border-line rounded-md min-w-0 px-2 py-1.5 text-sm text-t2";
async function request(path: string, options: RequestInit = {}) {
  const r = await fetch("/api/history" + path, {
    ...options,
    headers: { "Content-Type": "application/json" },
  });
  if (!r.ok) throw Error("Couldn’t load the mail history.");
  return r.json();
}

export function History() {
  const phone = usePhone();
  const [search, query] = useState("");
  const [status, filter] = useState("");
  const [mailbox, choose] = useState("");
  const [page, go] = useState(0);
  const [version, refresh] = useState(0);
  const [selected, select] = useState("");
  const [data, set] = useState<Results>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        fail(false);
        request("/search", {
          method: "POST",
          body: JSON.stringify({ q: search, mailbox, status, page }),
          signal: controller.signal,
        })
          .then((result) => {
            if (!controller.signal.aborted) set(result);
          })
          .catch(() => {
            if (!controller.signal.aborted) fail(true);
          });
      },
      search ? 220 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, status, mailbox, page, version]);
  function reset() {
    go(0);
    select("");
    set(undefined);
  }
  const active = selected || (!phone && data?.items[0]?.id) || "";
  return (
    <div className="absolute inset-0 grid sm:grid-cols-[320px_minmax(0,1fr)] lg:grid-cols-[380px_minmax(0,1fr)]">
      {(!phone || !active) && (
        <section className="flex flex-col min-h-0 min-w-0 sm:border-r border-line">
          <div className="p-3 grid gap-2">
            <label className="flex items-center gap-2 rounded-md bg-fill px-3 text-t2">
              <Search size={16} />
              <input
                aria-label="Search mail history"
                type="search"
                className="w-full min-w-0 py-2 bg-transparent text-base text-t1 outline-none"
                placeholder="Search messages, people or #number"
                maxLength={200}
                value={search}
                onChange={(e) => {
                  query(e.target.value);
                  reset();
                }}
              />
            </label>
            <div className="flex gap-2">
              <select
                className={field + " flex-1"}
                aria-label="Mailbox"
                value={mailbox}
                onChange={(e) => {
                  choose(e.target.value);
                  reset();
                }}
              >
                <option value="">All inboxes</option>
                {(data?.mailboxes ?? (mailbox ? [mailbox] : [])).map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <select
                className={field}
                aria-label="Filter by status"
                value={status}
                onChange={(e) => {
                  filter(e.target.value);
                  reset();
                }}
              >
                <option value="">All states</option>
                {Object.entries(labels).map(([v, name]) => (
                  <option value={v} key={v}>
                    {name}
                  </option>
                ))}
              </select>
              <IconButton
                label="Refresh history"
                onClick={() => refresh((x) => x + 1)}
              >
                <RefreshCw size={15} />
              </IconButton>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto min-h-0 px-2" key={page}>
            {failed ? (
              <p role="alert" className="p-3 text-warn">
                History unavailable. Refresh to retry.
              </p>
            ) : (
              data?.items.map((row) => (
                <button
                  key={row.id}
                  aria-pressed={active === row.id}
                  className="w-full block text-left p-3 rounded-lg hover:bg-card-hover aria-pressed:bg-fill"
                  onClick={() => select(row.id)}
                >
                  <div className="flex gap-2 text-xs text-t2">
                    <span className="flex-1 truncate">
                      {row.customer || row.label}
                    </span>
                    {new Date(row.stamp).toLocaleDateString()}
                  </div>
                  <div className="truncate text-sm font-medium my-1">
                    {row.subject}
                  </div>
                  <div className="text-xs text-t3 truncate">
                    #{row.number} · {row.label || row.mailbox} ·{" "}
                    {labels[row.status]}
                  </div>
                </button>
              ))
            )}
            {!failed && !data?.items.length && (
              <p className="text-sm text-t2 p-3">
                {data ? "No matching conversations" : "Searching…"}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 border-t border-line p-3 text-xs text-t2">
            <span className="flex-1">
              {data
                ? data.total +
                  (data.total === 1 ? " conversation" : " conversations")
                : ""}
            </span>
            <IconButton
              label="Previous page"
              disabled={!page}
              onClick={() => {
                go(page - 1);
                select("");
                set(undefined);
              }}
            >
              <ChevronLeft size={16} />
            </IconButton>
            {page + 1}
            <IconButton
              label="Next page"
              disabled={!data || (page + 1) * 30 >= data.total}
              onClick={() => {
                go(page + 1);
                select("");
                set(undefined);
              }}
            >
              <ChevronRight size={16} />
            </IconButton>
          </div>
        </section>
      )}
      {active && (
        <ThreadReader
          key={active}
          id={active}
          back={() => select("")}
          changed={() => refresh((v) => v + 1)}
        />
      )}
    </div>
  );
}

function ThreadReader({
  id,
  back,
  changed,
}: {
  id: string;
  back: () => void;
  changed: () => void;
}) {
  const [row, set] = useState<Thread>();
  const [reply, edit] = useState("");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fail("");
    request("/" + id, { signal: controller.signal })
      .then((r: Thread) => {
        set(r);
        edit(pending.get(id) ?? r.draft ?? "");
      })
      .catch(() => {
        if (!controller.signal.aborted)
          fail("Couldn’t load this conversation.");
      });
    return () => controller.abort();
  }, [id, attempt]);
  async function save(status?: Row["status"]) {
    if (!row) return;
    wait(true);
    fail("");
    try {
      await request("/" + id + (status ? "/status" : "/draft"), {
        method: status ? "PUT" : "POST",
        body: JSON.stringify(status ? { status } : { body: reply }),
      });
      if (status) {
        set({ ...row, status });
        changed();
      } else {
        pending.delete(id);
        set({ ...row, draft: reply });
      }
    } catch {
      fail("Couldn’t save. Check the connection and try again.");
    } finally {
      wait(false);
    }
  }
  return (
    <section className="min-w-0 overflow-y-auto">
      <div className="flex gap-2 items-center p-3 border-b border-line">
        <IconButton
          className="sm:hidden"
          label="Back to history"
          onClick={back}
        >
          <ChevronLeft size={18} />
        </IconButton>
        <span className="text-sm text-t2 truncate flex-1">
          {row && "FreeScout #" + row.number}
        </span>
        {row && (
          <select
            aria-label="Conversation status"
            className={field}
            disabled={busy}
            value={row.status}
            onChange={(e) => void save(e.target.value as Row["status"])}
          >
            {Object.entries(labels)
              .filter(([v]) => v !== "draft" || row.status === "draft")
              .map(([v, name]) => (
                <option key={v} value={v}>
                  {name}
                </option>
              ))}
          </select>
        )}
      </div>
      <div className="mx-auto max-w-[780px] p-5 sm:p-8 grid grid-cols-1 gap-5">
        {error && (
          <p role="alert" className="text-warn">
            {error}{" "}
            {!row && <Button onClick={() => retry(attempt + 1)}>Retry</Button>}
          </p>
        )}
        {!row && !error && <p className="text-t2">Loading conversation…</p>}
        {row && (
          <>
            <div className="min-w-0">
              <h1 className="text-xl font-medium tracking-tight break-words">
                {row.subject}
              </h1>
              <p className="text-sm text-t2 break-all mt-1.5">
                {row.customer || "Unknown sender"} · {row.mailbox}
              </p>
              <p className="text-xs text-t3 mt-2">
                {new Date(row.stamp).toLocaleString()} · Originally{" "}
                {labels[row.original]}
              </p>
            </div>
            {row.messages.length ? (
              <Conversation
                mail={{ from: row.customer }}
                messages={row.messages}
              />
            ) : (
              <p className="text-t2">No visible messages in this thread.</p>
            )}
            {!!row.files.length && (
              <Card className="grid gap-3">
                {row.files.map((file) => (
                  <div
                    key={file.id}
                    className="flex items-center gap-2 text-sm"
                  >
                    <Paperclip className="shrink-0" size={15} />
                    {file.missing ? (
                      <span className="text-warn truncate">
                        {file.name} · unavailable
                      </span>
                    ) : (
                      <a
                        className="underline truncate"
                        download
                        href={"/api/history/files/" + file.id}
                      >
                        {file.name}
                      </a>
                    )}
                    <span className="text-xs text-t2 ml-auto shrink-0">
                      {file.size < 1024
                        ? file.size + " B"
                        : (file.size / 1024).toLocaleString(undefined, {
                            maximumFractionDigits: 1,
                          }) + " KB"}
                    </span>
                  </div>
                ))}
              </Card>
            )}
            {row.canReply && row.status !== "spam" ? (
              <Card>
                <label className="block text-sm break-all">
                  Reply to {row.customer} from {row.mailbox}
                  <textarea
                    className="block mt-3 bg-transparent w-full min-h-24 text-base"
                    maxLength={100000}
                    disabled={busy}
                    value={reply}
                    placeholder="Write a reply"
                    onChange={(e) => {
                      edit(e.target.value);
                      pending.set(id, e.target.value);
                    }}
                  />
                </label>
                <div className="flex flex-wrap gap-2 items-center">
                  <Button
                    disabled={busy || !reply.trim() || reply === row.draft}
                    variant="solid"
                    size="md"
                    onClick={() => void save()}
                  >
                    Save draft
                  </Button>
                  <span className="text-xs text-t2">
                    {row.draft && reply === row.draft ? "Draft saved · " : ""}
                    Sending requires iPhone approval.
                  </span>
                </div>
              </Card>
            ) : (
              row.original !== "spam" &&
              row.status !== "spam" && (
                <p className="text-sm text-t2">
                  Replies require a valid recipient and one matching sender.{" "}
                  <button
                    className="underline"
                    onClick={() => settings("mail")}
                  >
                    Manage inboxes
                  </button>
                </p>
              )
            )}
          </>
        )}
      </div>
    </section>
  );
}
