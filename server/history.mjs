import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { home, state, randomKey, persist } from "./state.mjs";
import { accounts, accountId } from "./mail.mjs";

export const historyPath = join(home, "mail-history.sqlite");
export function openHistory(path = historyPath) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout=3000;
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS cases (
      id TEXT PRIMARY KEY, source TEXT, number INTEGER, subject TEXT,
      mailbox TEXT, label TEXT, customer TEXT, stamp INTEGER,
      original TEXT, local TEXT, seen TEXT);
    CREATE INDEX IF NOT EXISTS recent ON cases(stamp DESC);
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY, parent TEXT REFERENCES cases(id), kind TEXT,
      sender TEXT, stamp INTEGER, text TEXT, mid TEXT, seen TEXT);
    CREATE INDEX IF NOT EXISTS thread ON messages(parent, stamp);
    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY, parent TEXT REFERENCES messages(id),
      name TEXT, size INTEGER, data BLOB, seen TEXT);
    CREATE INDEX IF NOT EXISTS file_group ON files(parent);
    CREATE TABLE IF NOT EXISTS imports (
      source TEXT PRIMARY KEY, stamp INTEGER, missing INTEGER);
  `);
  return db;
}

let connection;
function database() {
  if (!connection && existsSync(historyPath)) connection = openHistory();
  return connection;
}
export function historySummary() {
  const db = database();
  if (!db) return null;
  // If SMTP succeeded while a bulk import held the write lock, finish recording its copy.
  for (const [id, entry] of Object.entries(state.historyCopies ?? {})) {
    try {
      recordReply(id, entry);
    } catch {
      break;
    }
  }
  const stats = db
    .prepare(
      `SELECT count(*) AS total,
    (SELECT count(*) FROM messages) AS messages,
    (SELECT count(*) FROM files WHERE data IS NOT NULL) AS files,
    (SELECT count(*) FROM files WHERE data IS NULL) AS missing,
    (SELECT max(stamp) FROM imports) AS at FROM cases`,
    )
    .get();
  return stats.at ? stats : null;
}

const statuses = ["open", "waiting", "done", "spam", "draft"];
const columns =
  "id, number, subject, mailbox, label, customer, stamp, original, COALESCE(local, original) AS status";
const matchAccount = (mailbox) => {
  const matches = accounts().filter(
    (a) => a.user.toLowerCase() === mailbox.toLowerCase(),
  );
  return matches.length === 1 ? matches[0] : null;
};
function draftId(id) {
  return createHash("sha256")
    .update("freescout:" + id)
    .digest("hex")
    .slice(0, 32);
}

export function attachHistory(app) {
  app.post("/api/history/search", async (c) => {
    const db = database();
    if (!db) return c.json({ items: [], total: 0, mailboxes: [] });
    const {
      q = "",
      status = "",
      mailbox = "",
      page = "0",
    } = await c.req.json();
    if (
      typeof q !== "string" ||
      typeof mailbox !== "string" ||
      q.length > 200 ||
      !/^\d{1,7}$/.test(page) ||
      (status && !statuses.includes(status))
    )
      return c.json({ error: "Invalid filter" }, 400);
    const filters = [],
      params = [];
    if (status) {
      filters.push("coalesce(local,original)=?");
      params.push(status);
    }
    if (mailbox) {
      filters.push("mailbox=?");
      params.push(mailbox);
    }
    if (q.trim()) {
      const pattern = "%" + q.trim().replace(/[!%_]/g, "!$&") + "%";
      filters.push(`(subject LIKE ? ESCAPE '!' OR customer LIKE ? ESCAPE '!' OR CAST(number AS TEXT)=?
       OR EXISTS(SELECT 1 FROM messages m WHERE m.parent=cases.id AND m.text LIKE ? ESCAPE '!'))`);
      params.push(pattern, pattern, q.trim().replace(/^#/, ""), pattern);
    }
    const where = filters.length ? " WHERE " + filters.join(" AND ") : "";
    const items = db
      .prepare(
        "SELECT " +
          columns +
          " FROM cases" +
          where +
          " ORDER BY stamp DESC,id LIMIT 30 OFFSET ?",
      )
      .all(...params, Number(page) * 30);
    return c.json({
      items,
      total: db
        .prepare("SELECT count(*) AS n FROM cases" + where)
        .get(...params).n,
      mailboxes: db
        .prepare("SELECT DISTINCT mailbox FROM cases ORDER BY mailbox")
        .all()
        .map((row) => row.mailbox),
    });
  });
  app.get("/api/history/files/:id", (c) => {
    const file = database()
      ?.prepare("SELECT name,data FROM files WHERE id=?")
      .get(c.req.param("id"));
    if (!file?.data) return c.notFound();
    c.header("Content-Type", "application/octet-stream");
    c.header(
      "Content-Disposition",
      "attachment; filename*=UTF-8''" +
        encodeURIComponent(file.name).replace(
          /['()*]/g,
          (ch) => "%" + ch.charCodeAt(0).toString(16),
        ),
    );
    return c.body(file.data);
  });
  app.get("/api/history/:id", (c) => {
    const db = database(),
      id = c.req.param("id");
    const row = db
      ?.prepare("SELECT " + columns + " FROM cases WHERE id=?")
      .get(id);
    if (!row) return c.notFound();
    const messages = db
      .prepare(
        "SELECT id,kind,sender,stamp AS at,text FROM messages WHERE parent=? ORDER BY stamp,length(id),id",
      )
      .all(id);
    const files = db
      .prepare(
        "SELECT f.id,name,size,data IS NULL AS missing FROM files f JOIN messages m ON m.id=f.parent WHERE m.parent=? ORDER BY f.id",
      )
      .all(id);
    const draft = state.drafts[draftId(id)];
    return c.json({
      ...row,
      messages,
      files,
      draft: draft?.text,
      canReply:
        !!matchAccount(row.mailbox) &&
        validAddress(row.customer) &&
        row.original !== "spam" &&
        row.status !== "spam",
    });
  });
  app.put("/api/history/:id/status", async (c) => {
    const { status } = await c.req.json();
    if (!statuses.includes(status) || status === "draft")
      return c.json({ error: "Invalid status" }, 400);
    const changed = database()
      ?.prepare("UPDATE cases SET local=? WHERE id=?")
      .run(status, c.req.param("id"));
    if (!changed?.changes) return c.notFound();
    return c.json({ ok: true });
  });
  app.post("/api/history/:id/draft", async (c) => {
    const { body } = await c.req.json();
    if (typeof body !== "string" || !body.trim() || body.length > 100000)
      return c.json({ error: "Check the reply text." }, 400);
    const db = database();
    const row = db
      ?.prepare("SELECT " + columns + " FROM cases WHERE id=?")
      .get(c.req.param("id"));
    if (!row) return c.notFound();
    const account = matchAccount(row.mailbox);
    if (
      !account ||
      !validAddress(row.customer) ||
      row.original === "spam" ||
      row.status === "spam"
    )
      return c.json(
        { error: "Check the connected sender and recipient." },
        409,
      );
    const id = draftId(row.id);
    const last = db
      .prepare(
        "SELECT mid FROM messages WHERE parent=? AND kind='incoming' ORDER BY stamp DESC,length(id) DESC,id DESC LIMIT 1",
      )
      .get(row.id);
    state.drafts[id] = {
      id,
      conversation: id,
      historyId: row.id,
      account: accountId(account),
      mailbox: row.mailbox,
      project: account.label || row.mailbox,
      to: row.customer,
      toName: row.customer,
      kind: "reply",
      subject: row.subject.replace(/[\r\n]/g, " "),
      text: body,
      base: randomKey(),
      at: Date.now(),
      by: "app",
      ...(last?.mid && /^<?[^<>\s@]+@[^<>\s@]+>?$/.test(last.mid)
        ? { inReplyTo: "<" + last.mid.replace(/[<>]/g, "") + ">" }
        : {}),
    };
    persist();
    return c.json({ ok: true });
  });
}
function validAddress(value) {
  return /^[^\s,;<>@]+@[^\s,;<>@]+$/.test(value);
}
export function queueHistoryCopy(draft, text) {
  const id = randomKey();
  state.historyCopies ??= {};
  state.historyCopies[id] = {
    parent: draft.historyId,
    sender: draft.mailbox,
    at: Date.now(),
    text,
  };
}
function recordReply(id, { parent, sender, at, text }) {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const inserted = db
      .prepare(
        "INSERT OR IGNORE INTO messages(id,parent,kind,sender,stamp,text) VALUES(?,?,'outgoing',?,?,?)",
      )
      .run(id, parent, sender, at, text);
    if (inserted.changes)
      db.prepare(
        "UPDATE cases SET local='waiting',stamp=max(stamp,?) WHERE id=?",
      ).run(at, parent);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  delete state.historyCopies[id];
  persist();
}
