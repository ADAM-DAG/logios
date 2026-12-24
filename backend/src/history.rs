use super::*;
use rusqlite::{Connection, OptionalExtension, params, types::ValueRef};
const COLUMNS: &str =
    "id,number,subject,mailbox,label,customer,stamp,original,coalesce(local,original) AS status";
const STATUSES: [&str; 5] = ["open", "waiting", "done", "spam", "draft"];
pub fn open(disk: &Store, preview: bool) -> Result<Connection> {
    let db = if preview {
        Connection::open("")?
    } else {
        Connection::open(disk.home.join("mail-history.sqlite"))?
    };
    db.execute_batch(include_str!("history.sql"))?;
    Ok(db)
}
pub fn rows(db: &Connection, sql: &str, params: impl rusqlite::Params) -> Result<Vec<V>> {
    let mut stmt = db.prepare(sql)?;
    let mut cursor = stmt.query(params)?;
    let mut result = vec![];
    while let Some(row) = cursor.next()? {
        let mut obj = json!({});
        for (i, key) in row.as_ref().column_names().iter().enumerate() {
            obj[*key] = match row.get_ref(i)? {
                ValueRef::Integer(n) => json!(n),
                ValueRef::Text(s) => json!(std::str::from_utf8(s)?),
                _ => V::Null,
            }
        }
        result.push(obj)
    }
    Ok(result)
}
pub fn summary(a: &App) -> Result<V> {
    if !a.disk.home.join("mail-history.sqlite").is_file() {
        return Ok(V::Null);
    }
    let mut db = open(&a.disk, false)?;
    let copies = a.data()["historyCopies"].take();
    if let Some(list) = copies.as_object() {
        for (id, x) in list {
            let tx = db.transaction()?;
            if tx.execute("INSERT OR IGNORE INTO messages(id,parent,kind,sender,stamp,text) VALUES(?,?,'outgoing',?,?,?)",params![id,st(&x["parent"]),st(&x["sender"]),x["at"].as_i64(),st(&x["text"])])?>0{
 tx.execute("UPDATE cases SET local='waiting',stamp=max(stamp,?) WHERE id=?",params![x["at"].as_i64(),st(&x["parent"])])?;}
            tx.commit()?;
            a.edit(|d| {
                remove(&mut d["historyCopies"], id);
                Ok(())
            })?;
        }
    }
    let report=rows(&db,"SELECT count(*) AS total,(SELECT count(*) FROM messages) AS messages,(SELECT count(*) FROM files WHERE data IS NOT NULL) AS files,(SELECT count(*) FROM files WHERE data IS NULL) AS missing,(SELECT max(stamp) FROM imports) AS at FROM cases",[])?.pop().unwrap_or_default();
    Ok(if report["at"].is_null() {
        V::Null
    } else {
        report
    })
}
fn search(db: &Connection, v: &V) -> Result<Response> {
    let status = st(&v["status"]);
    let mailbox = st(&v["mailbox"]);
    let q = st(&v["q"]).trim();
    let page = match &v["page"] {
        V::Null => 0,
        V::String(s) => s.parse::<u32>()?,
        n => u32::try_from(n.as_u64().context("page")?)?,
    };
    ensure!(
        page <= 9999999
            && q.chars().count() <= 200
            && (status.is_empty() || STATUSES.contains(&status))
            && ["q", "mailbox", "status"]
                .iter()
                .all(|k| v.get(*k).is_none_or(V::is_string))
    );
    let pattern = format!(
        "%{}%",
        q.replace('!', "!!").replace('%', "!%").replace('_', "!_")
    );
    let filter = "FROM cases WHERE (?1='' OR coalesce(local,original)=?1) AND (?2='' OR mailbox=?2) AND (?3='' OR subject LIKE ?4 ESCAPE '!' OR customer LIKE ?4 ESCAPE '!' OR CAST(number AS TEXT)=?5 OR EXISTS(SELECT 1 FROM messages m WHERE m.parent=cases.id AND m.text LIKE ?4 ESCAPE '!'))";
    let number = q.strip_prefix('#').unwrap_or(q);
    let items = rows(
        db,
        &format!("SELECT {COLUMNS} {filter} ORDER BY stamp DESC,id LIMIT 30 OFFSET ?6"),
        params![status, mailbox, q, pattern, number, page * 30],
    )?;
    let total: i64 = db.query_row(
        &format!("SELECT count(*) {filter}"),
        params![status, mailbox, q, pattern, number],
        |r| r.get(0),
    )?;
    let boxes = rows(
        db,
        "SELECT DISTINCT mailbox FROM cases ORDER BY mailbox",
        [],
    )?
    .into_iter()
    .map(|mut row| row["mailbox"].take())
    .collect::<Vec<_>>();
    reply(json!({"items":items,"total":total,"mailboxes":boxes}))
}
pub async fn api(a: &App, i: &Input, p: &[&str]) -> Result<Response> {
    let a = a.clone();
    let method = i.method.clone();
    let v = i.data.clone();
    let path = p.join("/");
    tokio::task::spawn_blocking(move || dispatch(&a, &method, &path, &v)).await?
}
fn dispatch(a: &App, method: &str, path: &str, v: &V) -> Result<Response> {
    let p = path.split('/').collect::<Vec<_>>();
    if !a.disk.home.join("mail-history.sqlite").is_file() {
        return if method == "POST" && path == "history/search" {
            reply(json!({"items":[],"total":0,"mailboxes":[]}))
        } else {
            missing()
        };
    }
    let db = open(&a.disk, false)?;
    match (method, p.as_slice()) {
        ("POST", ["history", "search"]) => search(&db, v),
        ("GET", ["history", "files", id]) => {
            let file = db
                .query_row(
                    "SELECT name,data FROM files WHERE id=? AND data IS NOT NULL",
                    [id],
                    |r| Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?)),
                )
                .optional()?;
            let Some((name, data)) = file else {
                return missing();
            };
            let name =
                percent_encoding::utf8_percent_encode(&name, percent_encoding::NON_ALPHANUMERIC);
            Ok(Response::builder()
                .header(hdr::CONTENT_TYPE, "application/octet-stream")
                .header(
                    hdr::CONTENT_DISPOSITION,
                    format!("attachment; filename*=UTF-8''{name}"),
                )
                .body(Body::from(data))?)
        }
        ("PUT", ["history", id, "status"]) => {
            let s = st(&v["status"]);
            ensure!(STATUSES[..4].contains(&s));
            if db.execute("UPDATE cases SET local=? WHERE id=?", params![s, id])? == 0 {
                return missing();
            }
            ok()
        }
        ("GET", ["history", id]) | ("POST", ["history", id, "draft"]) => {
            let Some(mut item) = rows(
                &db,
                &format!("SELECT {COLUMNS} FROM cases WHERE id=?"),
                [id],
            )?
            .pop() else {
                return missing();
            };
            let d = a.data();
            let accounts = mail::accounts(&d)
                .into_iter()
                .filter(|x| st(&x["user"]).eq_ignore_ascii_case(st(&item["mailbox"])))
                .collect::<Vec<_>>();
            let can = accounts.len() == 1
                && mail::valid(st(&item["customer"]))
                && item["original"] != "spam"
                && item["status"] != "spam";
            let key = &hash(format!("freescout:{id}"))[..32];
            if method == "GET" {
                item["messages"] = V::Array(rows(
                    &db,
                    "SELECT id,kind,sender,stamp AS at,text FROM messages WHERE parent=? ORDER BY stamp,length(id),id",
                    [id],
                )?);
                item["files"] = V::Array(rows(
                    &db,
                    "SELECT f.id,name,size,data IS NULL AS missing FROM files f JOIN messages m ON m.id=f.parent WHERE m.parent=? ORDER BY f.id",
                    [id],
                )?);
                item["draft"] = d["drafts"][key]["text"].clone();
                item["canReply"] = json!(can);
                return reply(item);
            }
            let body = st(&v["body"]);
            ensure!(!body.trim().is_empty() && body.chars().count() <= 100000);
            if !can {
                return fail(409, "Check the connected sender and recipient.");
            }
            let acct = &accounts[0];
            let mut draft = json!({
                "id": key,
                "conversation": key,
                "historyId": id,
                "account": mail::account_id(acct),
                "mailbox": item["mailbox"],
                "project": field(acct,"label",st(&item["mailbox"])),
                "to": item["customer"],
                "toName": item["customer"],
                "kind": "reply",
                "subject": st(&item["subject"]).replace(['\r','\n']," "),
                "text": body,
                "base": random(),
                "at": now(),
                "by": "app",
            });
            if let Some(mid)=db.query_row("SELECT mid FROM messages WHERE parent=? AND kind='incoming' ORDER BY stamp DESC,length(id) DESC,id DESC LIMIT 1",[id],|r|r.get::<_,Option<String>>(0)).optional()?.flatten().filter(|s|matches_re(r"^<?[^<>\s@]+@[^<>\s@]+>?$",s)){
 draft["inReplyTo"]=json!(format!("<{}>",mid.trim_matches(['<','>'])))}
            a.edit(|d| {
                d["drafts"][key] = draft;
                Ok(())
            })?;
            ok()
        }
        _ => missing(),
    }
}
