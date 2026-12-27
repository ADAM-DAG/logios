//! Bounded provider reads shared by Mail and Ask. Cursors contain positions,
//! never authentication material. Every folder is resolved against LIST again.
use super::*;
use async_imap::types::NameAttribute as Attr;
use conversation::Search;

pub(super) const PAGE: usize = 32;
pub(super) struct Page {
    pub rows: Vec<V>,
    pub next: V,
    pub gaps: Vec<String>,
}
pub(super) fn row_key(acc: &V, name: &str, sent: bool, validity: u32, uid: u32) -> String {
    // Only the Inbox has legacy reply draft identities. Other folders may reuse both UID values.
    let mut parts = json!([acc["host"], acc["user"], validity.to_string(), uid]);
    if !name.eq_ignore_ascii_case("INBOX") {
        parts.as_array_mut().unwrap().push(json!(name));
    }
    let key = hash(parts.to_string());
    format!("{}{}", if sent { "sent-" } else { "" }, &key[..32])
}

async fn folders(s: &mut Imap, scope: &str) -> Result<Vec<(String, bool)>> {
    if scope == "inbox" {
        return Ok(vec![("INBOX".into(), false)]);
    }
    let mut names = s.list(Some(""), Some("*")).await?;
    let mut list = vec![];
    while let Some(f) = names.try_next().await? {
        let name = f.name();
        let attr = f.attributes();
        if attr.contains(&Attr::NoSelect) || name.chars().any(char::is_control) {
            continue;
        }
        let sent =
            attr.contains(&Attr::Sent) || matches!(name, "Sent" | "Sent Items" | "INBOX.Sent");
        let archive = attr.contains(&Attr::Archive)
            || matches!(
                name.to_lowercase().as_str(),
                "archive" | "archives" | "inbox.archive"
            );
        if match scope {
            "all" => true,
            "sent" => sent,
            "archive" => archive || attr.contains(&Attr::All),
            _ => name.eq_ignore_ascii_case(scope),
        } {
            list.push((name.to_owned(), sent));
        }
    }
    list.sort_by_key(|(name, _)| (!name.eq_ignore_ascii_case("INBOX"), name.clone()));
    ensure!(!list.is_empty(), "Folder unavailable");
    Ok(list)
}

pub(super) async fn page(
    a: &App,
    acc: &V,
    scope: &str,
    search: &Search,
    cursor: &V,
    size: usize,
) -> Result<Page> {
    ensure!((1..=PAGE).contains(&size));
    let mut page = if acc["google"].is_string() {
        gmail::page(a, acc, scope, search, cursor, size).await?
    } else {
        imap(a, acc, scope, search, cursor, size).await?
    };
    for m in &mut page.rows {
        m["account"] = json!(account_id(acc));
        m["project"] = json!(field(acc, "label", st(&acc["user"])));
    }
    Ok(page)
}
async fn imap(
    a: &App,
    acc: &V,
    scope: &str,
    search: &Search,
    cursor: &V,
    size: usize,
) -> Result<Page> {
    let mut s = login(a, acc).await?;
    let list = folders(&mut s, scope).await?;
    let mut page = Page {
        rows: vec![],
        next: V::Null,
        gaps: vec![],
    };
    let start = if let Some(name) = cursor["name"].as_str() {
        list.iter()
            .position(|f| f.0 == name)
            .context("Folder changed")?
    } else {
        0
    };
    // Even a search with no hits has a bounded cost per continuation.
    let mut windows = 0;
    for (name, sent) in list.iter().skip(start) {
        if windows >= 12 || page.rows.len() == size {
            page.next = json!({"name":name});
            break;
        }
        windows += 1;
        let Ok(folder) = s.examine(name).await else {
            page.gaps.push(name.clone());
            continue;
        };
        let validity = folder.uid_validity.context("Missing UIDVALIDITY")?;
        let mut end = folder.exists;
        let mut limit = None;
        if cursor["name"] == *name && cursor["end"].is_number() {
            ensure!(cursor["validity"] == validity, "Folder changed");
            end = end.min(u32::try_from(cursor["end"].as_u64().unwrap())?);
            limit = cursor["uid"].as_u64();
        }
        while end > 0 {
            let room = size - page.rows.len();
            if room == 0 || windows > 12 {
                page.next = json!({"name":name,"validity":validity,"end":end,"uid":limit});
                return Ok(page);
            }
            let mut query = search.imap(*sent);
            if let Some(uid) = limit {
                if !query.is_empty() {
                    query.push(' ');
                }
                query.push_str(&format!("UID 1:{}", uid.saturating_sub(1).max(1)))
            }
            let low = end
                .saturating_sub(if query.is_empty() {
                    room as u32 - 1
                } else {
                    4095
                })
                .max(1);
            let mut hits = if query.is_empty() {
                (low..=end).collect::<Vec<_>>()
            } else {
                let (prefix, filter) = query
                    .strip_prefix("CHARSET UTF-8 ")
                    .map_or(("", query.as_str()), |q| ("CHARSET UTF-8 ", q));
                s.search(format!("{prefix}{low}:{end} {filter}"))
                    .await?
                    .into_iter()
                    .filter(|x| (low..=end).contains(x))
                    .collect()
            };
            hits.sort_unstable_by(|a, b| b.cmp(a));
            let more = hits.len() > room;
            hits.truncate(room);
            end = if more {
                *hits.last().unwrap() - 1
            } else {
                low - 1
            };
            windows += 1;
            if hits.is_empty() {
                continue;
            }
            let range = hits
                .iter()
                .rev()
                .map(u32::to_string)
                .collect::<Vec<_>>()
                .join(",");
            let mut stream = s
                .fetch(range, "(UID FLAGS RFC822.SIZE BODY.PEEK[]<0.262144>)")
                .await?;
            let mut batch = vec![];
            while let Some(item) = stream.try_next().await? {
                let uid = item.uid.context("Missing UID")?;
                ensure!(hits.contains(&item.message) && limit.is_none_or(|u| u > uid as u64));
                let msg = item
                    .body()
                    .and_then(|b| mail_parser::MessageParser::default().parse(b))
                    .context("Unreadable mail")?;
                let sent = *sent;
                let sender = (if sent { msg.to() } else { msg.from() }).and_then(|x| x.first());
                let address = sender
                    .as_ref()
                    .and_then(|s| s.address())
                    .unwrap_or_default();
                let from =
                    sender
                        .as_ref()
                        .and_then(|s| s.name())
                        .unwrap_or(if address.is_empty() {
                            "Unknown"
                        } else {
                            address
                        });
                let body = cut(
                    msg.body_text(0)
                        .as_deref()
                        .unwrap_or("No plain text available."),
                    32000,
                );
                let unread = !item.flags().any(|f| f == async_imap::types::Flag::Seen);
                let bulk = msg.headers().get("list-unsubscribe").is_some()
                    || msg.headers().get("list-id").is_some()
                    || msg.headers().get("precedence").is_some_and(|h| {
                        matches!(
                            String::from_utf8_lossy(h.raw_value())
                                .trim()
                                .to_ascii_lowercase()
                                .as_str(),
                            "bulk" | "list"
                        )
                    });
                let bucket =
                    inbox_view::priority(address, msg.subject().unwrap_or_default(), &body, bulk);
                let n = item.body().map_or(0, |b| b.len());
                let partial = msg.body_text(0).is_some_and(|s| s.len() > 32000)
                    || item.size.map_or(n >= 262144, |len| len as usize > n);
                let mut row = json!({
                    "id": row_key(acc,name,sent,validity,uid),
                    "uid":uid,"validity":folder.uid_validity,
                    "unread":unread,"bulk":bulk,
                    "from": from,
                    "address": address,
                    "messageId": msg.message_id().map(|m|format!("<{m}>")),
                    "subject": msg.subject().unwrap_or("(no subject)"),
                    "receivedAt": msg.date().map_or(0,|t|t.to_timestamp()*1000),
                    "summary": cut(&body,180),
                    "brief": [],
                    "body": body,
                    "bucket": bucket,
                    "state": "open",
                    "mailbox":acc["user"],"folder":name,"sent":sent,
                    "root":msg.references().or_else(||msg.in_reply_to()).and_then(|v|v.get(0)).or_else(||msg.message_id()),
                    "project": "Personal",
                });
                merge(&mut row, content::detail(&msg, partial, true));
                batch.push(row);
            }
            ensure!(batch.len() == hits.len(), "Mail changed while reading");
            batch.sort_by_key(|m| std::cmp::Reverse(m["uid"].as_u64()));
            limit = batch.last().and_then(|m| m["uid"].as_u64());
            page.rows.extend(batch);
        }
    }
    Ok(page)
}

pub(super) async fn search(a: &App, v: &V) -> Result<Response> {
    let d = a.data();
    let search =
        Search::parse(v).map_err(|_| Problem(422, "Use a short name, address or topic.".into()))?;
    let scope = field(v, "folder", "all");
    ensure!(scope.len() <= 256 && !scope.chars().any(char::is_control));
    let list = accounts(&d);
    let mut rows = vec![];
    let mut gaps = vec![];
    let mut next = json!({});
    let cursors = &v["cursors"];
    let selected = list
        .iter()
        .filter(|acc| {
            let id = account_id(acc);
            (st(&v["account"]).is_empty() || v["account"] == id)
                && (cursors.is_null() || cursors.get(id).is_some())
        })
        .collect::<Vec<_>>();
    ensure!(!selected.is_empty());
    let size = (64 / selected.len()).clamp(1, PAGE);
    let search = &search;
    let mut work = futures_util::stream::iter(selected.into_iter().cloned().collect::<Vec<_>>())
        .map(|acc: V| async move {
            let id = account_id(&acc);
            let result = tokio::time::timeout(
                Duration::from_secs(40),
                page(a, &acc, scope, search, &cursors[&id], size),
            )
            .await;
            (acc, id, result)
        })
        .buffer_unordered(3);
    while let Some((acc, id, result)) = work.next().await {
        if let Ok(Ok(page)) = result {
            for mut row in page.rows {
                let key = st(&row["id"]).to_owned();
                row["state"] = json!(field(&d["status"], &key, "open"));
                if let Some(label) = d["mailLabels"][&key].as_str() {
                    row["bucket"] = json!(label)
                }
                rows.push(row)
            }
            if !page.next.is_null() {
                next[&id] = page.next
            }
            for folder in page.gaps {
                gaps.push(format!("{} · {folder}", st(&acc["user"])))
            }
        } else {
            gaps.push(st(&acc["user"]).to_owned());
            next[&id] = cursors[&id].clone();
        }
    }
    ensure!(accounts(&a.data()) == list);
    reply(json!({"rows":rows,"cursors":next,"gaps":gaps}))
}
