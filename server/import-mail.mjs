import { createInterface } from "node:readline";
import { Parser } from "htmlparser2";
import { openHistory, historyPath } from "./history.mjs";
import { randomKey, key } from "./state.mjs";

function plain(html) {
  let text = "",
    hidden = 0,
    link = "";
  const blocked = new Set(["script", "style", "head"]);
  const breaks = new Set(["div", "p", "li", "tr", "blockquote", "br", "hr"]);
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === "a" && /^https?:\/\//i.test(attrs.href)) link = attrs.href;
      if (name === "img" && attrs.alt && !hidden) text += attrs.alt;
      if (blocked.has(name)) hidden++;
      if (!hidden && breaks.has(name)) text += "\n";
    },
    onclosetag(name) {
      if (name === "a") {
        if (link && !hidden && !text.endsWith(link)) text += " (" + link + ")";
        link = "";
      }
      if (blocked.has(name)) hidden--;
      if (!hidden && breaks.has(name)) text += "\n";
    },
    ontext(value) {
      if (!hidden) text += value;
    },
  });
  parser.end(html);
  return text.replace(/\n{3,}/g, "\n\n").trim();
}
function check(value) {
  if (!value) throw Error();
}
function integer(value) {
  const n = Number(value);
  check(Number.isSafeInteger(n) && n >= 0);
  return n;
}
function str(value) {
  check(value == null || typeof value === "string");
  return (value ?? "").replaceAll("\0", "");
}
async function run() {
  process.umask(0o077);
  key(); // Only import into an initialized installation.
  const [source, mode, missingPolicy] = process.argv.slice(2);
  check(
    /^[A-Za-z0-9_-]{1,48}$/.test(source) && ["preview", "apply"].includes(mode),
  );
  const apply = mode === "apply";
  const db = openHistory(apply ? historyPath : "");
  // Empty SQLite path uses a private, temporary database for previews.
  const marker = randomKey(),
    counts = { case: 0, message: 0, file: 0 };
  const id = (v) => {
    check(integer(v) > 0);
    return source + ":" + integer(v);
  };
  let header,
    end = false,
    complete = false,
    missing = 0,
    bytes = 0,
    drafts = 0,
    notes = 0;
  try {
    db.exec(apply ? "BEGIN IMMEDIATE" : "BEGIN");
    const putCase =
      db.prepare(`INSERT INTO cases(id,source,number,subject,customer,mailbox,label,stamp,original,seen)
      VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      subject=excluded.subject,customer=excluded.customer,label=excluded.label,original=excluded.original,
      stamp=max(cases.stamp,excluded.stamp),seen=excluded.seen
      WHERE cases.mailbox=excluded.mailbox AND cases.number=excluded.number AND cases.customer=excluded.customer AND cases.seen<>excluded.seen`);
    const putMessage =
      db.prepare(`INSERT INTO messages(id,parent,kind,sender,stamp,text,mid,seen) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,sender=excluded.sender,text=excluded.text,mid=excluded.mid,stamp=excluded.stamp,seen=excluded.seen
      WHERE messages.parent=excluded.parent AND messages.seen<>excluded.seen`);
    const putFile =
      db.prepare(`INSERT INTO files(id,parent,name,size,data,seen) VALUES(?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET data=coalesce(excluded.data,files.data),seen=excluded.seen
      WHERE files.parent=excluded.parent AND files.name=excluded.name AND files.size=excluded.size AND files.seen<>excluded.seen`);
    const parentCase = db.prepare("SELECT 1 FROM cases WHERE id=? AND seen=?");
    const parentMessage = db.prepare(
      "SELECT 1 FROM messages WHERE id=? AND seen=?",
    );
    for await (const line of createInterface({
      input: process.stdin,
      crlfDelay: Infinity,
    })) {
      check(!complete);
      const row = JSON.parse(line);
      if (!header) {
        check(row.format === "logios-freescout-1");
        header = row;
        continue;
      }
      if (end) {
        check(row.complete === true);
        complete = true;
        continue;
      }
      if (row.end) {
        for (const k of Object.keys(counts)) check(row.end[k] === counts[k]);
        end = true;
        continue;
      }
      const k = row.kind;
      check(Object.hasOwn(counts, k));
      counts[k]++;
      const stamp = integer(row.stamp ?? 0) * 1000;
      if (k === "case") {
        const status =
          Number(row.state) === 1
            ? "draft"
            : [null, "open", "waiting", "done", "spam"][integer(row.status)];
        check(status && row.mailbox);
        check(
          putCase.run(
            id(row.id),
            source,
            integer(row.number),
            str(row.subject) || "(no subject)",
            str(row.customer),
            str(row.mailbox),
            str(row.label),
            stamp,
            status,
            marker,
          ).changes,
        );
      } else if (k === "message") {
        const kind =
          Number(row.state) === 2
            ? [null, "incoming", "outgoing", "note"][integer(row.type)]
            : "draft";
        check(kind && parentCase.get(id(row.parent), marker));
        if (kind === "draft") drafts++;
        if (kind === "note") notes++;
        check(
          putMessage.run(
            id(row.id),
            id(row.parent),
            kind,
            str(row.sender),
            stamp,
            plain(str(row.body)),
            str(row.mid),
            marker,
          ).changes,
        );
      } else {
        check(parentMessage.get(id(row.parent), marker));
        const size = integer(row.size);
        let data = null;
        if (row.data === null) missing++;
        else {
          check(size <= 32 * 1024 * 1024);
          const content = Buffer.from(str(row.data), "base64");
          check(
            content.length === size && content.toString("base64") === row.data,
          );
          if (apply) data = content;
          bytes += size;
        }
        check(
          putFile.run(
            id(row.id),
            id(row.parent),
            str(row.name).replace(/[\\/\x00-\x1f]/g, "_"),
            size,
            data,
            marker,
          ).changes,
        );
      }
    }
    check(complete);
    const summary = {
      conversations: counts.case,
      messages: counts.message,
      notes,
      drafts,
      attachments: counts.file,
      bytes,
      missing,
      excluded: integer(header.excluded),
    };
    console.log(JSON.stringify(summary));
    if (missing) {
      console.log(
        "Some files are missing, changed or over 32 MiB. Check the source before applying. Use --allow-missing to keep placeholders.",
      );
      if (apply) check(missingPolicy === "allow");
    }
    if (apply) {
      db.prepare(
        "INSERT OR REPLACE INTO imports(source,stamp,missing) VALUES(?,?,?)",
      ).run(source, Date.now(), missing);
      db.exec("COMMIT");
      console.log("Saved. Refresh Logios and open Mail → History.");
    } else {
      db.exec("ROLLBACK");
      console.log(
        "Preview only. Repeat with --apply to import. Keep the same source name for future updates.",
      );
    }
  } finally {
    db.close();
  }
}
run().catch(() => {
  console.error(
    "No import committed. Check source, file availability, IDs and disk space.",
  );
  process.exitCode = 1;
});
