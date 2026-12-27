import { useState, useRef } from "react";
import { Inbox, Check, LockKeyhole } from "lucide-react";
import { Button, Card } from "@/ui";
import { json } from "@/lib/api";
import type { Mailbox } from "./MailboxSettings";
import { mailAddresses } from "./agentPlan";

type Entry = {
  user: string;
  label: string;
  state?: "checking" | "connected" | "failed";
  error?: string;
};
const field =
  "w-full min-w-0 bg-bg text-t1 border border-line rounded-lg px-3 py-2 text-base";
const hosts = {
  hostinger: ["Hostinger Mail", "imap.hostinger.com", "smtp.hostinger.com"],
  fastmail: ["Fastmail", "imap.fastmail.com", "smtp.fastmail.com"],
  other: ["Other IMAP", "", ""],
};
export function BulkMail({
  boxes,
  initial,
  provider,
  cancel,
  finish,
}: {
  boxes: Mailbox[];
  initial?: string[];
  provider?: string;
  cancel: () => void;
  finish: () => Promise<void>;
}) {
  const [kind, pick] = useState<keyof typeof hosts>(
    provider === "fastmail"
      ? "fastmail"
      : provider && provider !== "hostinger"
        ? "other"
        : "hostinger",
  );
  const [imap, setImap] = useState("");
  const [smtp, setSmtp] = useState("");
  const [source, set] = useState(initial?.join("\n") ?? "");
  const [out, setOut] = useState(false);
  const [entries, show] = useState<Entry[]>([]);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const passwords = useRef(new Map<string, HTMLInputElement>());
  const host = hosts[kind][1] || imap.trim().toLowerCase();
  const smtpHost = hosts[kind][2] || smtp.trim().toLowerCase();
  const found = mailAddresses(source);
  const newUsers = found.filter(
    (user) => !boxes.some((b) => b.user.toLowerCase() === user.toLowerCase()),
  );
  const connected = entries.filter((e) => e.state === "connected").length;
  const remaining = entries.length - connected;
  function review() {
    warn("");
    if (!newUsers.length) {
      warn("Paste at least one new mailbox address.");
      return;
    }
    if (boxes.length + newUsers.length > 20) {
      warn(
        "There’s room for " +
          (20 - boxes.length) +
          " more inboxes. Shorten the list and retry.",
      );
      return;
    }
    if (
      !/^[a-z0-9.-]+$/.test(host) ||
      (out && !/^[a-z0-9.-]+$/.test(smtpHost))
    ) {
      warn("Enter the server host without a port.");
      return;
    }
    show(newUsers.map((user) => ({ user, label: "" })));
  }
  function patch(user: string, props: Partial<Entry>) {
    show((prev) => prev.map((e) => (e.user === user ? { ...e, ...props } : e)));
  }
  async function save() {
    wait(true);
    warn("");
    const queue = entries.filter((e) => e.state !== "connected");
    async function worker() {
      while (queue.length) {
        const row = queue.shift()!;
        const input = passwords.current.get(row.user);
        if (!input?.value) {
          patch(row.user, {
            state: "failed",
            error: "Enter this mailbox’s password.",
          });
          continue;
        }
        patch(row.user, { state: "checking", error: "" });
        try {
          await json("/api/services/mail", {
            method: "PUT",
            body: JSON.stringify({
              host,
              user: row.user,
              label: row.label.trim(),
              secret: input.value,
              createOnly: true,
              ...(out ? { smtpHost } : {}),
            }),
          });
          input.value = "";
          patch(row.user, { state: "connected" });
        } catch (e) {
          patch(row.user, { state: "failed", error: (e as Error).message });
        }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    wait(false);
  }
  return (
    <div className="grid gap-4 min-w-0">
      <div>
        <h3 className="font-medium text-lg">Add multiple inboxes</h3>
        <p className="text-sm text-t2">
          One provider per batch. Only include real mailboxes. Aliases already
          arrive in their main inbox.
        </p>
      </div>
      {!entries.length ? (
        <>
          <label className="grid gap-1 text-sm text-t2">
            Provider
            <select
              aria-label="Provider"
              className={field}
              value={kind}
              onChange={(e) => pick(e.target.value as keyof typeof hosts)}
            >
              {Object.entries(hosts).map(([key, [name]]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {kind === "other" && (
            <input
              aria-label="Shared IMAP host"
              className={field}
              value={imap}
              placeholder="IMAP host"
              onChange={(e) => setImap(e.target.value)}
            />
          )}
          <label className="grid gap-1.5 text-sm text-t2">
            Mailbox addresses
            <textarea
              aria-label="Mailbox addresses"
              className={field}
              rows={6}
              maxLength={16000}
              spellCheck={false}
              autoCapitalize="none"
              value={source}
              placeholder={
                "sales@example.com\nsupport@example.com\nbilling@example.com"
              }
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <p className="text-t2 text-sm">
            Paste a list, CSV column or AI output. Logios extracts addresses
            locally. Leave passwords out.
          </p>
          {found.length > 0 && (
            <div className="text-sm">
              {newUsers.length} new · {found.length - newUsers.length} already
              connected · duplicates skipped
            </div>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="accent-white"
              checked={out}
              onChange={(e) => setOut(e.target.checked)}
            />
            Set up outgoing mail for this batch
          </label>
          {out && kind === "other" && (
            <input
              aria-label="Shared SMTP host"
              className={field}
              value={smtp}
              placeholder="SMTP host"
              onChange={(e) => setSmtp(e.target.value)}
            />
          )}
          <div className="flex gap-2">
            <Button variant="solid" size="md" onClick={review}>
              Review inboxes
            </Button>
            <Button size="md" onClick={cancel}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <>
          <Card className="grid gap-2 text-sm">
            <span className="flex items-center gap-2">
              <LockKeyhole size={15} /> {host} · TLS 993
            </span>
            {out && (
              <span className="break-all">
                {smtpHost} · TLS 465 · Same password
              </span>
            )}
            <p className="text-t2">
              Check the destination before entering passwords. Logios checks
              each login and saves successful accounts on this dashboard. No
              email is sent.
            </p>
            {kind === "hostinger" && (
              <a
                href="https://www.hostinger.com/support/how-to-create-an-app-password-for-hostinger-email/"
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-4"
              >
                Get Hostinger app passwords ↗
              </a>
            )}
          </Card>
          <div role="status" className="flex gap-2 items-center text-sm">
            <Inbox size={16} /> {connected} of {entries.length} connected
          </div>
          <div className="divide-y divide-line border-y border-line">
            {entries.map((row) => (
              <div key={row.user} className="grid gap-2 py-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="break-all flex-1">{row.user}</span>
                  {row.state === "connected" ? (
                    <span className="text-ok flex gap-1 items-center">
                      <Check size={14} />
                      Connected
                    </span>
                  ) : row.state === "checking" ? (
                    "Checking…"
                  ) : (
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        show(entries.filter((e) => e.user !== row.user))
                      }
                    >
                      Skip
                    </Button>
                  )}
                </div>
                {row.state !== "connected" && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      className={field}
                      disabled={busy}
                      aria-label={"Label for " + row.user}
                      value={row.label}
                      placeholder="Label (optional)"
                      onChange={(e) =>
                        patch(row.user, { label: e.target.value })
                      }
                    />
                    <input
                      className={field}
                      disabled={busy}
                      aria-label={"Password for " + row.user}
                      type="password"
                      autoComplete="new-password"
                      placeholder="Mailbox app password"
                      ref={(el) => {
                        if (el) passwords.current.set(row.user, el);
                        else passwords.current.delete(row.user);
                      }}
                    />
                  </div>
                )}
                {row.error && (
                  <p role="alert" className="text-warn text-sm">
                    {row.error}
                  </p>
                )}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 sticky bottom-0 bg-raise py-2">
            {!!remaining && (
              <Button
                size="md"
                disabled={busy}
                variant="solid"
                onClick={() => void save()}
              >
                {busy
                  ? "Connecting…"
                  : entries.some((e) => e.state === "failed")
                    ? "Retry remaining"
                    : "Test and connect"}
              </Button>
            )}
            {connected ? (
              <Button size="md" disabled={busy} onClick={() => void finish()}>
                Done
              </Button>
            ) : (
              <Button disabled={busy} size="md" onClick={() => show([])}>
                Edit list
              </Button>
            )}
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-warn">
          {error}
        </p>
      )}
    </div>
  );
}
