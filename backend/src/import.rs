use super::*;
use rusqlite::{TransactionBehavior, params};
use std::io::BufRead;

fn plain(html: &str) -> Result<String> {
    fn walk(node: &tl::Node, parser: &tl::Parser, out: &mut String, depth: usize) {
        if depth > 64 {
            return;
        }
        match node {
            tl::Node::Raw(raw) => {
                out.push_str(&html_escape::decode_html_entities(&raw.as_utf8_str()))
            }
            tl::Node::Tag(tag) => {
                let name = tag.name().as_utf8_str().to_lowercase();
                if matches!(name.as_str(), "script" | "style" | "head") {
                    return;
                }
                let breaks = matches!(
                    name.as_str(),
                    "div" | "p" | "li" | "tr" | "blockquote" | "br" | "hr"
                );
                if breaks {
                    out.push('\n')
                }
                if name == "img"
                    && let Some(Some(alt)) = tag.attributes().get("alt")
                {
                    out.push_str(&html_escape::decode_html_entities(&alt.as_utf8_str()))
                }
                for child in tag.children().top().iter() {
                    if let Some(n) = child.get(parser) {
                        walk(n, parser, out, depth + 1)
                    }
                }
                if name == "a"
                    && let Some(Some(href)) = tag.attributes().get("href")
                {
                    let href = href.as_utf8_str();
                    let link = html_escape::decode_html_entities(&href);
                    if matches_re("(?i)^https?://", &link) && !out.ends_with(link.as_ref()) {
                        out.push_str(" (");
                        out.push_str(&link);
                        out.push(')')
                    }
                }
                if breaks {
                    out.push('\n')
                }
            }
            _ => {}
        }
    }
    let dom = tl::parse(html, tl::ParserOptions::default()).map_err(|_| anyhow::anyhow!("HTML"))?;
    let mut out = String::new();
    for node in dom.children() {
        if let Some(n) = node.get(dom.parser()) {
            walk(n, dom.parser(), &mut out, 0)
        }
    }
    Ok(regex::Regex::new("\n{3,}")?
        .replace_all(out.trim(), "\n\n")
        .into_owned())
}
fn integer(v: &V) -> Result<i64> {
    let n = if let Some(s) = v.as_str() {
        s.parse::<i64>()?
    } else {
        v.as_i64().context("integer")?
    };
    ensure!((0..=9007199254740991).contains(&n));
    Ok(n)
}
fn text(v: &V) -> Result<String> {
    ensure!(v.is_string() || v.is_null());
    Ok(st(v).replace('\0', ""))
}
pub fn run(disk: &Store) -> Result<()> {
    disk.owner()?;
    let args = env::args().skip(2).collect::<Vec<_>>();
    ensure!(
        args.len() >= 2
            && matches_re("^[A-Za-z0-9_-]{1,48}$", &args[0])
            && matches!(args[1].as_str(), "preview" | "apply")
    );
    let apply = args[1] == "apply";
    let source = &args[0];
    let marker = random();
    let id = |v: &V| -> Result<String> {
        let n = integer(v)?;
        ensure!(n > 0);
        Ok(format!("{source}:{n}"))
    };
    let mut db = history::open(disk, !apply)?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let mut excluded = None;
    let mut ended = false;
    let mut complete = false;
    let mut counts = json!({"case":0,"message":0,"file":0});
    let (mut missing, mut bytes, mut drafts, mut notes) = (0, 0i64, 0, 0);
    let mut input = std::io::stdin().lock();
    let mut line = Vec::new();
    loop {
        line.clear();
        if input
            .by_ref()
            .take(48 * 1024 * 1024)
            .read_until(b'\n', &mut line)?
            == 0
        {
            break;
        }
        ensure!(!complete && line.len() < 48 * 1024 * 1024);
        let r: V = serde_json::from_slice(&line)?;
        if excluded.is_none() {
            ensure!(r["format"] == "logios-freescout-1");
            excluded = Some(integer(&r["excluded"])?);
            continue;
        }
        if ended {
            ensure!(r["complete"] == true);
            complete = true;
            continue;
        }
        if r["end"].is_object() {
            ensure!(r["end"] == counts);
            ended = true;
            continue;
        }
        let kind = st(&r["kind"]);
        let key = id(&r["id"])?;
        let stamp = if r["stamp"].is_null() {
            0
        } else {
            integer(&r["stamp"])?.checked_mul(1000).context("date")?
        };
        let changes = match kind {
            "case" => {
                let status = if integer(&r["state"])? == 1 {
                    "draft"
                } else {
                    match integer(&r["status"])? {
                        1 => "open",
                        2 => "waiting",
                        3 => "done",
                        4 => "spam",
                        _ => bail!("status"),
                    }
                };
                let mailbox = text(&r["mailbox"])?;
                ensure!(!mailbox.is_empty());
                let subject = text(&r["subject"])?;
                tx.execute(
                    include_str!("put_case.sql"),
                    params![
                        key,
                        source,
                        integer(&r["number"])?,
                        if subject.is_empty() {
                            "(no subject)"
                        } else {
                            &subject
                        },
                        text(&r["customer"])?,
                        mailbox,
                        text(&r["label"])?,
                        stamp,
                        status,
                        marker
                    ],
                )?
            }
            "message" => {
                let parent = id(&r["parent"])?;
                tx.query_row(
                    "SELECT 1 FROM cases WHERE id=? AND seen=?",
                    params![parent, marker],
                    |_| Ok(()),
                )?;
                let kind = if integer(&r["state"])? == 2 {
                    match integer(&r["type"])? {
                        1 => "incoming",
                        2 => "outgoing",
                        3 => {
                            notes += 1;
                            "note"
                        }
                        _ => bail!("type"),
                    }
                } else {
                    drafts += 1;
                    "draft"
                };
                tx.execute(
                    include_str!("put_message.sql"),
                    params![
                        key,
                        parent,
                        kind,
                        text(&r["sender"])?,
                        stamp,
                        plain(&text(&r["body"])?)?,
                        text(&r["mid"])?,
                        marker
                    ],
                )?
            }
            "file" => {
                let parent = id(&r["parent"])?;
                tx.query_row(
                    "SELECT 1 FROM messages WHERE id=? AND seen=?",
                    params![parent, marker],
                    |_| Ok(()),
                )?;
                let size = integer(&r["size"])?;
                let data = if r.get("data") == Some(&V::Null) {
                    missing += 1;
                    None
                } else {
                    ensure!(size <= 32 * 1024 * 1024);
                    let content = STANDARD.decode(r["data"].as_str().context("attachment")?)?;
                    ensure!(content.len() as i64 == size);
                    bytes += size;
                    apply.then_some(content)
                };
                let name = text(&r["name"])?
                    .replace(|c: char| c.is_control() || matches!(c, '/' | '\\'), "_");
                tx.execute(
                    include_str!("put_file.sql"),
                    params![key, parent, name, size, data, marker],
                )?
            }
            _ => bail!("record"),
        };
        ensure!(changes == 1);
        counts[kind] = json!(counts[kind].as_u64().unwrap_or_default() + 1);
    }
    ensure!(complete);
    println!(
        "{}",
        json!({
            "conversations": counts["case"],
            "messages": counts["message"],
            "attachments": counts["file"],
            "notes": notes,
            "drafts": drafts,
            "bytes": bytes,
            "missing": missing,
            "excluded": excluded,
        })
    );
    if missing != 0 {
        println!("Some files are missing. Check the source before applying.");
        ensure!(!apply || args.get(2).is_some_and(|s| s == "allow"))
    }
    if apply {
        tx.execute(
            "INSERT OR REPLACE INTO imports(source,stamp,missing) VALUES(?,?,?)",
            params![source, now(), missing],
        )?;
        tx.commit()?;
        println!("Saved. Refresh Logios and open Mail → History.")
    } else {
        tx.rollback()?;
        println!("Preview only. Repeat with --apply to import.")
    }
    Ok(())
}
