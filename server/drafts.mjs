import { queueHistoryCopy } from "./history.mjs";
import { mailAllowed, needsMac, smtpFor } from "./mail.mjs";
import { createPublicKey, verify, createHash } from "node:crypto";
import { state, persist, read, randomKey } from "./state.mjs";
import { phoneDraft } from "./plugins.mjs";
import { mailTask } from "./chat.mjs";

const hash = (value) => createHash("sha256").update(value).digest("hex");

export function replyDraft(message, text) {
  const { id, account, mailbox, project, address, from, subject, messageId } =
    message;
  return {
    id,
    conversation: id,
    account,
    mailbox,
    project,
    kind: "reply",
    to: address,
    toName: from,
    subject,
    // Only copy a single, well-formed identifier into the outgoing headers.
    ...(/^<[^<>\s@]+@[^<>\s@]+>$/.test(messageId)
      ? { inReplyTo: messageId }
      : {}),
    text,
    base: randomKey(),
    by: "app",
    at: Date.now(),
  };
}

export async function saveReply(c, message) {
  const { body } = await c.req.json();
  if (typeof body !== "string" || !body.trim())
    return c.json({ error: "Empty draft" }, 400);
  const phone = c.req.query("view") === "phone";
  const current = state.drafts[message.id];
  if (phone && current)
    return c.json({ error: "A reply already exists. Review it in Drafts." }, 409);
  if (needsMac(current))
    return c.json({ error: "Review this draft on your Mac." }, 409);
  const draft = replyDraft(message, body);
  state.drafts[message.id] = draft;
  persist();
  return c.json({ ok: true, draft: phone ? phoneDraft(draft) : draft });
}

export function authorize(draft, input, der) {
  const { action, body, device, signedAt, base, signature } = input;
  if (
    !draft ||
    !der ||
    draft.base !== base ||
    device !== hash(der).slice(0, 16) ||
    !Number.isSafeInteger(signedAt) ||
    Math.abs(Date.now() - signedAt) > 120000 ||
    !["send", "delete", "update"].includes(action)
  )
    return false;
  const message = [
    "logios-draft-v1",
    action,
    draft.id,
    base,
    body == null ? "-" : hash(body),
    signedAt,
  ].join("\n");
  return verify(
    "sha256",
    Buffer.from(message),
    createPublicKey({ key: der, format: "der", type: "spki" }),
    Buffer.from(signature, "base64"),
  );
}

export function attachDrafts(app) {
  app.post("/api/mail/device", async (c) => {
    const { key } = await c.req.json();
    const der = Buffer.from(key, "base64");
    if (
      der.length > 160 ||
      createPublicKey({ key: der, format: "der", type: "spki" })
        .asymmetricKeyDetails?.namedCurve !== "prime256v1"
    )
      return c.notFound();
    const id = hash(der).slice(0, 16);
    state.phones ??= {};
    if (Object.keys(state.phones).length < 20) {
      state.phones[id] = key;
      persist();
    }
    return c.json({ id, trusted: read("trusted", null) === id });
  });
  app.post("/api/mail/drafts/:id/write", async (c) => {
    const { current, instruction } = await c.req.json();
    const draft = state.drafts[c.req.param("id")];
    if (!draft?.account) return c.notFound();
    if (!mailAllowed(draft.account, true))
      return c.json({ error: "Allow access to this inbox in Chat access first." }, 403);
    return c.json({
      draft: await mailTask(draft.account, true,
        "Revise the following draft. " + (instruction || "") + "\n" + current,
      ),
    });
  });
  app.post("/api/mail/drafts/:id", async (c) => {
    const input = await c.req.json();
    const id = c.req.param("id"),
      draft = state.drafts[id];
    const phone = state.phones?.[input.device];
    if (
      !phone ||
      input.device !== read("trusted", null) ||
      !authorize(draft, input, Buffer.from(phone, "base64"))
    )
      return c.json({ error: "Untrusted phone or stale draft" }, 403);
    if (needsMac(draft)) return c.json({ error: "Review this draft on your Mac." }, 409);
    const text = input.body ?? draft.text;
    if (input.action === "update") {
      draft.text = text;
      draft.base = randomKey();
      draft.at = Date.now();
      persist();
      return c.json({ ok: true, draft: c.req.query("view") === "phone" ? phoneDraft(draft) : draft });
    }
    if (input.action === "send") {
      const smtp = smtpFor(draft);
      if (!smtp) return c.json({ error: "SMTP disabled on this server" }, 409);
      if (!/^[^\s,;<>@]+@[^\s,;<>@]+$/.test(draft.to))
        return c.json({ error: "Invalid recipient" }, 400);
      // Consume the signed revision before any network I/O. Never automatically retry a send.
      draft.base = randomKey();
      persist();
      const { createTransport } = await import("nodemailer");
      const transport = createTransport({
        host: smtp.host,
        port: 465,
        secure: true,
        auth: { user: smtp.user, pass: smtp.password },
        disableFileAccess: true,
        disableUrlAccess: true,
        connectionTimeout: 10000,
        socketTimeout: 20000,
      });
      await transport.sendMail({
        from: smtp.from,
        to: draft.to,
        subject: /^re:/i.test(draft.subject)
          ? draft.subject
          : "Re: " + draft.subject,
        ...(draft.inReplyTo
          ? { inReplyTo: draft.inReplyTo, references: [draft.inReplyTo] }
          : {}),
        text,
      });
      if (draft.historyId) queueHistoryCopy(draft, text);
      if (state.drafts[id] !== draft) {
        persist();
        return c.json({ ok: true });
      }
      if (!draft.historyId) state.status[id] = "waiting";
    }
    delete state.drafts[id];
    persist();
    return c.json({ ok: true });
  });
}
