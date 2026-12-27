import { createHash, randomUUID } from "node:crypto";

import { state, persist, read } from "./state.mjs";

import { password, protect } from "./mail-credentials.mjs";

const cache = new WeakMap();
export function inbox(settings) {
  const found = cache.get(settings);
  if (found && found.until > Date.now()) return found.result;
  const result = load(settings);
  cache.set(settings, { result, until: Date.now() + 60000 });
  return result;
}
export const accountId = ({ host, user }) =>
  createHash("sha256")
    .update(JSON.stringify([host, user]))
    .digest("hex")
    .slice(0, 20);
export function accounts() {
  return state.accounts ?? (state.plugins.mail ? [state.plugins.mail] : []);
}
// The legacy preview has no one-time chat approval workflow. Direct AI
// actions require explicit grants for both the capability and the account.
export function mailAllowed(id, draft) {
  const account = accounts().find((a) => accountId(a) === id);
  return !!account && (!account.google || account.googleAI === true) &&
    state.access?.read === "allow" && (!draft || state.access?.draft === "allow") &&
    state.access?.["account-" + id] === "allow";
}

export function attachMailAccess(app) {
  function policy() {
    const entries = [
      { key: "read", label: "Read mail" },
      { key: "draft", label: "Write reply drafts" },
      ...accounts().map(a => ({
        key: "account-" + accountId(a), label: a.user, locked: !!a.google && a.googleAI !== true,
      })),
    ].map(e => {
      const mode = state.access?.[e.key];
      return { ...e, mode: e.locked ? "block" : mode === undefined ? "ask" :
        ["ask", "allow"].includes(mode) ? mode : "block" };
    });
    return { entries, revision: state.accessRevision ?? null, directMailOnly: true };
  }
  app.get("/api/chat/access", c => c.json(policy()));
  app.put("/api/chat/access", async c => {
    const { key, mode, revision } = await c.req.json();
    const current = policy();
    if (revision !== current.revision || !["allow", "ask", "block"].includes(mode) ||
        !current.entries.some(e => e.key === key && !e.locked))
      return c.json({ error: "Reload chat access and try again." }, 409);
    state.access ??= {};
    state.access[key] = mode;
    state.accessRevision = randomUUID();
    if (mode !== "allow") {
      if (key.startsWith("account-")) delete state.mailRules?.[key.slice(8)];
      else delete state.mailRules;
    }
    persist();
    return c.json(policy());
  });
}

export function needsMac(d) {
  return !!(d && (d.doc || d.html || d.formatting || d.files?.length || d.attachments ||
    d.cc?.length || d.bcc?.length || /[,;]/.test(d.to)));
}

export async function collect(list = accounts(), fetchInbox = inbox) {
  const replies = await Promise.allSettled(list.map(fetchInbox));
  const mailboxes = list.map((account, i) => ({
    id: accountId(account),
    user: account.user,
    label: account.label || account.user,
    host: account.host,
    sending: !!account.smtp,
    online: replies[i].status === "fulfilled",
  }));
  const rows = replies.flatMap((result, i) =>
    result.status === "fulfilled"
      ? result.value.map((m) => ({
          ...m,
          account: mailboxes[i].id,
          project: mailboxes[i].label,
        }))
      : [],
  );
  return { mailboxes, rows: rows.sort((a, b) => b.receivedAt - a.receivedAt) };
}
export function smtpFor(draft) {
  const list = accounts();
  const account = list.find((a) => accountId(a) === draft.account);
  if (draft.account && !account) return null;
  if (account?.google) return null;
  if (account?.smtp)
    return { ...account.smtp, password: password(account.smtp, "password") };
  const fallback = read("smtp.json", null);
  return fallback && (!draft.account || fallback.from === account.user)
    ? { ...fallback, password: password(fallback, "password") }
    : null;
}
export async function connectMail(input, settings) {
  const id = accountId(settings);
  const old = accounts().find((a) => accountId(a) === id);
  function validateSave() {
    const exists = accounts().some((a) => accountId(a) === id);
    if (input.createOnly && exists) throw Error();
    if (input.updateId && (!exists || input.updateId !== id)) throw Error();
    if (!exists && accounts().length >= 20) throw Error();
  }
  validateSave();
  settings.label = String(input.label || settings.user).slice(0, 100);
  const login = settings.secret;
  protect(settings, "secret");
  await inbox(settings);
  if (input.smtpHost) {
    if (
      !/^[a-z0-9.-]+$/i.test(input.smtpHost) ||
      !/^\S+@\S+$/.test(settings.user)
    )
      throw Error();
    const smtp = {
      host: input.smtpHost,
      user: settings.user,
      password: input.smtpSecret || login,
      from: settings.user,
    };
    const { createTransport } = await import("nodemailer");
    const transport = createTransport({
      host: smtp.host,
      port: 465,
      secure: true,
      auth: { user: smtp.user, pass: smtp.password },
      connectionTimeout: 8000,
      socketTimeout: 10000,
    });
    try {
      await transport.verify();
    } finally {
      transport.close();
    }
    protect(smtp, "password");
    settings.smtp = smtp;
  } else if (old?.smtp) settings.smtp = old.smtp;
  validateSave();
  state.accounts = [...accounts().filter((a) => accountId(a) !== id), settings];
  delete state.plugins.mail;
  state.digest = null;
  persist();
}
export function disconnectMail(id) {
  const existing = accounts();
  if (!existing.some((a) => accountId(a) === id)) return false;
  state.accounts = existing.filter((a) => accountId(a) !== id);
  delete state.access?.["account-" + id];
  delete state.mailRules?.[id];
  state.accessRevision = randomUUID();
  delete state.plugins.mail;
  state.digest = null;
  persist();
  return true;
}
async function load(account) {
  const { host, user } = account;
  const secret = password(account, "secret");
  const [{ ImapFlow }, { simpleParser }] = await Promise.all([
    import("imapflow"),
    import("mailparser"),
  ]);
  const client = new ImapFlow({
    host,
    port: 993,
    secure: true,
    auth: { user, pass: secret },
    logger: false,
    connectionTimeout: 6500,
    greetingTimeout: 6000,
    socketTimeout: 9000,
    disableAutoIdle: true,
  });
  client.on("error", () => client.close());
  const timer = setTimeout(() => client.close(), 15000);
  try {
    await client.connect();
    const box = await client.mailboxOpen("INBOX", { readOnly: true });
    const rows = [];
    if (!box.exists) return rows;
    const range = Math.max(1, box.exists - 24) + ":*";
    for await (const item of client.fetch(range, {
      uid: true,
      flags: true,
      envelope: true,
      source: { maxLength: 256 * 1024 },
    })) {
      const sender = item.envelope.from?.[0];
      const id = createHash("sha256")
        .update(JSON.stringify([host, user, String(box.uidValidity), item.uid]))
        .digest("hex")
        .slice(0, 32);
      const parsed = await simpleParser(item.source, {
        skipImageLinks: true,
        skipTextToHtml: true,
      });
      const body = (parsed.text || "No plain text available.").slice(0, 32000);
      rows.unshift({
        id,
        from: sender?.name || sender?.address || "Unknown",
        address: sender?.address || "",
        messageId: parsed.messageId,
        subject: item.envelope.subject || "(no subject)",
        receivedAt: item.envelope.date?.getTime() || 0,
        summary: body.slice(0, 180),
        brief: [],
        body,
        bucket: item.flags.has("\\Seen") ? "fyi" : "needs",
        state: "open",
        mailbox: user,
        project: "Personal",
      });
    }
    return rows;
  } finally {
    clearTimeout(timer);
    client.close();
  }
}
