import { GoogleMail } from "./GoogleMail";
import { BulkMail } from "./BulkMail";
import { useState } from "react";
import { Inbox, Plus, LockKeyhole } from "lucide-react";
import { Button, Card } from "@/ui";

export type Mailbox = {
  id: string;
  label: string;
  user: string;
  host: string;
  online: boolean;
  sending: boolean;
  gmail?: boolean;
  aiAllowed?: boolean;
};

const providers = [
  {
    id: "gmail",
    name: "Gmail",
    host: "imap.gmail.com",
    smtp: "smtp.gmail.com",
    help: "Use a Google app password with 2-Step Verification. Some accounts only allow OAuth.",
    url: "https://support.google.com/accounts/answer/185833",
  },
  {
    id: "hostinger",
    name: "Hostinger Mail",
    host: "imap.hostinger.com",
    smtp: "smtp.hostinger.com",
    help: "Use your full email address and a dedicated Hostinger app password. For Titan or Google Workspace, use your provider’s settings instead.",
    url: "https://www.hostinger.com/support/how-to-create-an-app-password-for-hostinger-email/",
  },
  {
    id: "icloud",
    name: "iCloud Mail",
    host: "imap.mail.me.com",
    smtp: "",
    help: "Use an Apple app-specific password. Try your mailbox name without @icloud.com as the username. Incoming mail only.",
    url: "https://support.apple.com/en-us/102525",
  },
  {
    id: "fastmail",
    name: "Fastmail",
    host: "imap.fastmail.com",
    smtp: "smtp.fastmail.com",
    help: "Use your Fastmail login address and an app password with mail access.",
    url: "https://www.fastmail.com/help/articles/1500000278342/",
  },
];
const field =
  "w-full min-w-0 bg-bg text-t1 border border-line rounded-md px-3 py-2 text-base placeholder:text-t3";
const caption = "grid min-w-0 gap-1.5 text-sm text-t2";

type Props = {
  initialUsers?: string[];
  preset?: string;
  initialUser?: string;
  assist?: () => void;
  replies?: boolean;
  boxes: Mailbox[];
  change: (path: string, body: object, method: string) => Promise<unknown>;
  refresh: () => Promise<void>;
};

export function MailboxSettings({
  boxes,
  change,
  refresh,
  replies,
  preset,
  initialUser,
  initialUsers,
  assist,
}: Props) {
  const [bulk, multiple] = useState(!!initialUsers);
  const [form, setForm] = useState<"new" | Mailbox | null>(() =>
    boxes.length && (!preset || boxes.length >= 20) ? null : "new",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  function show(next: typeof form) {
    setError("");
    setStatus("");
    setForm(next);
  }
  async function save(values: object, remove?: Mailbox) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result = remove
        ? await change("mailboxes/" + remove.id, {}, "DELETE")
        : await change("services/mail", values, "PUT");
      setForm(null);
      setStatus(
        remove
          ? (result as { revoked?: boolean })?.revoked === false
            ? "Disconnected locally. Remove access in your Google account to finish."
            : "Inbox disconnected."
          : form === "new"
            ? "Inbox connected."
            : "Inbox updated.",
      );
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-4 px-4 pb-5">
      {bulk ? (
        <BulkMail
          initial={initialUsers}
          provider={preset ?? (initialUsers ? "other" : "hostinger")}
          boxes={boxes}
          cancel={() => multiple(false)}
          finish={async () => {
            multiple(false);
            show(null);
            await refresh();
          }}
        />
      ) : (
        <>
          {!busy && boxes.length < 20 && (!form || form === "new") && (
            <Button
              size="md"
              className="justify-self-start"
              onClick={() => multiple(true)}
            >
              <Plus size={15} />
              Add multiple inboxes
            </Button>
          )}
          {assist && (
            <Button className="justify-self-start" onClick={assist}>
              Set up mail with AI
            </Button>
          )}
          {boxes.length > 0 && !form && (
            <div className="divide-y divide-line border-y border-line">
              {boxes.map((box) => (
                <div
                  key={box.id}
                  className="flex items-center flex-wrap gap-3 py-3"
                >
                  <Inbox size={18} className="text-t2" />
                  <div className="min-w-[140px] flex-1 [overflow-wrap:anywhere]">
                    <div className="font-medium">{box.label}</div>
                    {box.user !== box.label && (
                      <div className="text-sm text-t2">{box.user}</div>
                    )}
                    <div className="text-sm text-t2">
                      <span className={box.online ? "text-ok" : "text-warn"}>
                        {box.online ? "Online" : "Offline"}
                      </span>{" "}
                      ·{" "}
                      {box.gmail
                        ? box.sending
                          ? "Google · Send and Trash"
                          : "Google · Read only"
                        : box.sending
                          ? "SMTP configured"
                          : "Read only"}
                    </div>
                  </div>
                  {!form && (
                    <div className="flex gap-1">
                      <Button
                        aria-label={"Edit " + box.user}
                        disabled={busy}
                        onClick={() => show(box)}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        aria-label={"Disconnect " + box.user}
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(
                              "Disconnect " +
                                box.user +
                                " on " +
                                box.host +
                                (box.gmail
                                  ? "? Logios will request revocation from Google. Saved drafts stay here."
                                  : "? Saved drafts stay on this server."),
                            )
                          )
                            void save({}, box);
                        }}
                      >
                        Disconnect
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          {form ? (
            <InboxForm
              done={async () => {
                show(null);
                setStatus("Gmail connected.");
                await refresh();
              }}
              initialHost={
                form === "new"
                  ? providers.find((p) => p.id === preset)?.host
                  : undefined
              }
              initialUser={form === "new" ? initialUser : undefined}
              replies={replies && form === "new"}
              boxes={boxes}
              editing={form === "new" ? undefined : form}
              busy={busy}
              save={save}
              cancel={() => show(null)}
              error={error}
            />
          ) : (
            <>
              {error && (
                <p role="alert" className="text-warn">
                  {error}
                </p>
              )}
              <div className="flex items-center flex-wrap gap-3">
                {boxes.length < 20 ? (
                  <Button
                    disabled={busy}
                    variant="solid"
                    size="md"
                    onClick={() => show("new")}
                  >
                    <Plus size={15} />
                    {boxes.length ? "Add another inbox" : "Add an inbox"}
                  </Button>
                ) : (
                  <span>20 inboxes connected</span>
                )}
                <span role="status" className="text-sm text-t2">
                  {status}
                </span>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function InboxForm({
  done,
  initialHost,
  initialUser,
  replies = false,
  boxes,
  editing,
  busy,
  save,
  cancel,
  error,
}: {
  done: () => Promise<void>;
  initialHost?: string;
  initialUser?: string;
  boxes: Mailbox[];
  replies?: boolean;
  editing?: Mailbox;
  busy: boolean;
  save: (values: object) => Promise<void>;
  cancel: () => void;
  error: string;
}) {
  const [password, usePassword] = useState(false);
  const [preset, choose] = useState(editing?.host ?? initialHost ?? "");
  const [custom, setCustom] = useState("");
  const [label, setLabel] = useState(editing?.label ?? "");
  const [user, setUser] = useState(editing?.user ?? initialUser ?? "");
  const [outgoing, setOutgoing] = useState(
    replies && initialHost !== "imap.mail.me.com",
  );
  const [smtp, setSmtp] = useState("");
  const host = preset || custom.trim().toLowerCase();
  const provider = providers.find((p) => p.host === preset);
  const saved = Array.from(new Set(boxes.map((box) => box.host))).filter(
    (h) => h && !providers.some((p) => p.host === h),
  );
  function selectProvider(value: string) {
    choose(value);
    usePassword(false);
    setOutgoing(
      replies && providers.find((p) => p.host === value)?.smtp !== "",
    );
    setSmtp("");
    setCustom("");
  }
  const duplicate =
    !editing &&
    boxes.some((b) => b.user === user.trim() && b.host.toLowerCase() === host);
  const sameLabel = boxes.some(
    (b) => b.id !== editing?.id && b.label === (label.trim() || user.trim()),
  );
  return (
    <form
      className="scroll-mt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (duplicate || busy || (preset === "imap.gmail.com" && !password))
          return;
        const values = Object.fromEntries(new FormData(e.currentTarget));
        void save({
          ...values,
          host,
          user: user.trim(),
          label: String(values.label).trim(),
          ...(editing ? { updateId: editing.id } : { createOnly: true }),
          ...(outgoing ? { smtpHost: provider?.smtp || smtp.trim() } : {}),
        });
      }}
    >
      <fieldset disabled={busy} className="grid gap-4 min-w-0">
        <div>
          <h3 className="font-medium text-lg">
            {editing ? "Edit inbox" : "Add an inbox"}
          </h3>
          <p className="text-sm text-t2">
            Read both personal and work mail here. Keep your existing email
            address and provider.
          </p>
        </div>
        {!editing && (
          <label className={caption}>
            Mail provider
            <select
              className={field}
              value={preset}
              onChange={(e) => selectProvider(e.target.value)}
            >
              <option value="">Other · manual IMAP</option>
              {providers.map((p) => (
                <option key={p.host} value={p.host}>
                  {p.name}
                </option>
              ))}
              {!!saved.length && (
                <optgroup label="Use the same server">
                  {saved.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
        )}
        {!editing && !preset && !custom && (
          <Button
            variant="solid"
            size="md"
            className="h-10"
            onClick={() => selectProvider("imap.gmail.com")}
          >
            Connect Gmail with Google
          </Button>
        )}
        {preset === "imap.gmail.com" && !password ? (
          <GoogleMail
            editing={editing}
            initialUser={initialUser}
            replies={replies}
            done={done}
            cancel={cancel}
            password={() => usePassword(true)}
          />
        ) : (
          <>
            {!preset && saved.length === 1 && !custom && (
              <button
                type="button"
                className="text-left text-sm underline underline-offset-4 [overflow-wrap:anywhere]"
                onClick={() => selectProvider(saved[0])}
              >
                Use the same server · {saved[0]}
              </button>
            )}
            {!preset ? (
              <label className={caption}>
                IMAP host
                <input
                  required
                  className={field}
                  aria-label="IMAP host"
                  placeholder="imap.example.com"
                  pattern="[a-zA-Z0-9.\-]+"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                />
              </label>
            ) : (
              <Card className="grid gap-2 text-sm text-t2 [overflow-wrap:anywhere]">
                <span className="flex gap-2 items-center text-t1">
                  <LockKeyhole size={15} className="shrink-0" />
                  {host} · TLS 993
                </span>
                {provider && (
                  <p>
                    {provider.help}{" "}
                    <a
                      className="underline"
                      href={provider.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Provider help ↗
                    </a>
                  </p>
                )}
              </Card>
            )}
            {!provider && (
              <p className="text-sm text-t2">
                Use IMAP with TLS on port 993. For Google Workspace, choose
                Gmail.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={caption}>
                Email or username
                <input
                  required
                  className={field}
                  aria-label="Username"
                  autoCapitalize="none"
                  spellCheck={false}
                  readOnly={!!editing}
                  placeholder="you@example.com"
                  autoComplete="off"
                  value={user}
                  onChange={(e) => setUser(e.target.value)}
                />
              </label>
              <label className={caption}>
                Label · optional
                <input
                  className={field}
                  aria-label="Mailbox label"
                  name="label"
                  placeholder="Work"
                  maxLength={100}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </label>
            </div>
            {sameLabel && !duplicate && (
              <p className="text-sm text-warn">
                This label is already in use. Choose a different one to filter
                these inboxes separately.
              </p>
            )}
            {duplicate && (
              <p role="alert" className="text-warn">
                Already connected. Cancel and choose Edit to update this inbox.
              </p>
            )}
            <label className={caption}>
              {provider?.id === "hostinger"
                ? "Mailbox password"
                : "App password"}
              <input
                key={JSON.stringify([host, user])}
                required
                className={field}
                type="password"
                autoComplete="new-password"
                name="secret"
                aria-label={
                  provider?.id === "hostinger"
                    ? "Mailbox password"
                    : "App password"
                }
              />
            </label>
            {provider?.smtp !== "" && (
              <label className="flex gap-2 items-center text-sm">
                <input
                  type="checkbox"
                  className="accent-white"
                  checked={outgoing}
                  onChange={(e) => setOutgoing(e.target.checked)}
                />
                {editing?.sending
                  ? "Update outgoing mail settings"
                  : "Set up outgoing mail"}{" "}
                · optional
              </label>
            )}
            {outgoing ? (
              <div className="grid gap-3">
                {provider ? (
                  <p className="text-sm">{provider.smtp} · TLS 465</p>
                ) : (
                  <label className={caption}>
                    SMTP host · TLS 465
                    <input
                      required
                      className={field}
                      aria-label="SMTP host"
                      placeholder="smtp.example.com"
                      value={smtp}
                      onChange={(e) => setSmtp(e.target.value)}
                    />
                  </label>
                )}
                <label className={caption}>
                  SMTP password
                  <input
                    key={JSON.stringify([host, user, smtp])}
                    type="password"
                    autoComplete="new-password"
                    name="smtpSecret"
                    className={field}
                    placeholder="Use the IMAP password by default"
                  />
                </label>
                <p className="text-sm text-t2">
                  Use your full email address as the username. Approve sending
                  on your Mac or trusted iPhone. The check sends no message.
                </p>
              </div>
            ) : (
              editing?.sending && (
                <p className="text-sm text-t2">
                  Your current SMTP settings and password will stay unchanged.
                </p>
              )
            )}
            <p className="text-sm text-t2">
              Credentials are saved on this dashboard. Only connect to servers
              you trust.
            </p>
            {error && (
              <p role="alert" className="text-warn">
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <Button
                disabled={busy || duplicate}
                type="submit"
                variant="solid"
                size="md"
              >
                {busy ? "Checking…" : "Test and save"}
              </Button>
              <Button disabled={busy} size="md" onClick={cancel}>
                Cancel
              </Button>
            </div>
          </>
        )}
      </fieldset>
    </form>
  );
}
