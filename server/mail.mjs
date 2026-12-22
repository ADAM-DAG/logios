import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { createHash } from "node:crypto";

let cache;
export function invalidate() {
  cache = undefined;
}
export function inbox(settings) {
  if (cache?.settings === settings && cache.until > Date.now())
    return cache.result;
  const result = load(settings);
  cache = { settings, result, until: Date.now() + 60000 };
  return result;
}
async function load({ host, user, secret }) {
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
