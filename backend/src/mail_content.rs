//! Only the server builds MIME. The editor sends a bounded, structured document.
//! Neither HTML nor headers from the browser are passed through to SMTP.
use super::*;
use lettre::message::{
    Attachment, Mailbox, MessageBuilder, MultiPart, SinglePart, header::ContentType,
};
use std::fs;

const MAX_BYTES: usize = 18 * 1024 * 1024;
const MAX_MESSAGE: usize = 36 * 1024 * 1024;

pub(super) fn needs_mac(draft: &V) -> bool {
    draft["doc"].is_object()
        || draft["formatting"].is_string()
        || !st(&draft["html"]).is_empty()
        || draft["attachments"] == true
        || !arr(&draft["files"]).is_empty()
        || ["cc", "bcc"]
            .iter()
            .any(|k| !st(&draft[*k]).is_empty() || !arr(&draft[*k]).is_empty())
        || st(&draft["to"]).contains([',', ';'])
}
pub(super) fn recipients(v: &V) -> Result<[String; 3]> {
    let mut seen = HashSet::new();
    let mut result = [String::new(), String::new(), String::new()];
    for (field, dest) in ["to", "cc", "bcc"].into_iter().zip(&mut result) {
        let input = st(&v[field]);
        ensure!(input.len() <= 16384 && !input.contains(['\r', '\n']));
        let mut list = vec![];
        for addr in input
            .split([',', ';'])
            .map(str::trim)
            .filter(|a| !a.is_empty())
        {
            if addr.len() > 254 || !valid(addr) || addr.parse::<lettre::Address>().is_err() {
                return fail(422, "Enter valid email addresses, separated by commas.");
            }
            if !seen.insert(addr.to_lowercase()) {
                return fail(
                    422,
                    "Remove the duplicate email address from To, Cc or Bcc.",
                );
            }
            if seen.len() > 50 {
                return fail(422, "Use up to 50 recipients per message.");
            }
            list.push(addr);
        }
        *dest = list.join(", ");
    }
    Ok(result)
}

#[derive(Default)]
struct BodyText {
    html: String,
    plain: String,
}
impl BodyText {
    fn node(&mut self, n: &V, depth: usize) -> Result<()> {
        ensure!(depth < 18);
        let tag = match st(&n["type"]) {
            "doc" => "",
            "paragraph" => "p",
            "bulletList" => "ul",
            "orderedList" => "ol",
            "listItem" => "li",
            "blockquote" => "blockquote",
            "heading" => match n["attrs"]["level"].as_u64() {
                Some(1) => "h1",
                Some(2) => "h2",
                _ => "h3",
            },
            "hardBreak" => {
                self.html.push_str("<br>");
                self.plain.push('\n');
                return Ok(());
            }
            "text" => {
                let text = n["text"].as_str().context("missing text")?;
                let mut html = html_escape::encode_text(text).into_owned();
                self.plain.push_str(text);
                ensure!(arr(&n["marks"]).len() <= 6);
                for mark in arr(&n["marks"]) {
                    let tag = match st(&mark["type"]) {
                        "bold" => "strong",
                        "italic" => "em",
                        "underline" => "u",
                        "strike" => "s",
                        "code" => "code",
                        "link" => {
                            let href = st(&mark["attrs"]["href"]);
                            let url = Url::parse(href)?;
                            if !matches!(url.scheme(), "http" | "https")
                                || !url.username().is_empty()
                                || url.password().is_some()
                                || href.len() > 2048
                                || href.chars().any(char::is_control)
                            {
                                return fail(422, "Use an http or https link.");
                            }
                            let safe = html_escape::encode_double_quoted_attribute(url.as_str());
                            html = format!("<a href=\"{safe}\">{html}</a>");
                            if text != url.as_str() {
                                self.plain.push_str(&format!(" <{url}>"));
                            }
                            continue;
                        }
                        _ => bail!("unsupported style"),
                    };
                    html = format!("<{tag}>{html}</{tag}>");
                }
                self.html.push_str(&html);
                return Ok(());
            }
            _ => {
                return fail(
                    422,
                    "Unsupported formatting. Paste as plain text and try again.",
                );
            }
        };
        if !tag.is_empty() {
            self.html.push_str(&format!("<{tag}>"));
        }
        if tag == "blockquote" {
            self.plain.push_str("> ");
        }
        for (i, c) in arr(&n["content"]).iter().enumerate() {
            if tag == "ol" {
                self.plain.push_str(&format!("{}. ", i + 1));
            }
            if tag == "ul" {
                self.plain.push_str("• ");
            }
            self.node(c, depth + 1)?;
        }
        if !tag.is_empty() {
            if tag == "p" && arr(&n["content"]).is_empty() {
                self.html.push_str("<br>");
            }
            self.html.push_str(&format!("</{tag}>"));
            if matches!(tag, "p" | "h1" | "h2" | "h3") {
                self.plain.push('\n');
            }
        }
        Ok(())
    }
}
pub(super) fn format_body(v: &V) -> Result<(String, V)> {
    if v["doc"].is_null() {
        return Ok((st(&v["text"]).to_owned(), V::Null));
    }
    let mut out = BodyText::default();
    ensure!(v["doc"]["type"] == "doc" && v["doc"].to_string().len() <= 256000);
    out.node(&v["doc"], 0)?;
    // Keep ordinary text drafts compatible with the plain-text phone editor.
    let simple = arr(&v["doc"]["content"]).iter().all(|block| {
        block["type"] == "paragraph"
            && arr(&block["content"])
                .iter()
                .all(|child| child["type"] == "text" && arr(&child["marks"]).is_empty())
    });
    if simple {
        return Ok((out.plain.trim_end_matches('\n').to_string(), V::Null));
    }
    ensure!(out.html.len() <= 256000 && out.plain.len() <= 64000);
    Ok((
        out.plain.trim_end_matches('\n').to_string(),
        json!(out.html),
    ))
}

pub(super) fn filename(name: &str) -> String {
    let clean: String = name
        .chars()
        .filter(|c| {
            !c.is_control()
                && !matches!(c,'/'|'\\'|':'|'"'|'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
        })
        .take(150)
        .collect();
    let name = clean.trim().trim_start_matches('.');
    if name.is_empty() {
        "attachment.bin".into()
    } else {
        name.into()
    }
}
fn path(id: &str) -> String {
    format!("mail-file-{id}")
}
fn bytes(a: &App, f: &V) -> Result<Vec<u8>> {
    let id = st(&f["hash"]);
    ensure!(hex_id(id, 64));
    let b = fs::read(a.disk.home.join(path(id)))?;
    ensure!(b.len() <= MAX_BYTES && f["size"] == b.len() && hash(&b) == id);
    Ok(b)
}
pub(super) fn save_files(a: &App, v: &V, old: &V) -> Result<V> {
    ensure!(v["files"].is_null() || v["files"].is_array());
    let files = arr(&v["files"]);
    if files.len() > 20 {
        return fail(422, "Attach up to 20 files.");
    }
    let mut total = 0;
    let mut saved = vec![];
    let mut pending = vec![];
    for file in files {
        let meta = if let Some(raw) = file["data"].as_str() {
            let b = STANDARD.decode(raw)?;
            let id = hash(&b);
            let meta = json!({"name":filename(st(&file["name"])),"size":b.len(),"hash":id});
            pending.push((id, b));
            meta
        } else {
            ensure!(arr(&old["files"]).contains(file));
            file.clone()
        };
        total += meta["size"].as_u64().context("size")? as usize;
        if total > MAX_BYTES {
            return fail(422, "Attachments can total up to 18 MB.");
        }
        saved.push(meta);
    }
    for (id, b) in pending {
        a.disk.write(&path(&id), &b)?;
    }
    Ok(json!(saved))
}
// Only remove blobs whose last reference was explicitly discarded, edited out
// or aged out of the same 100-message Sent history.
pub(super) fn prune(a: &App, removed: &V) {
    let s = a.settings.lock().unwrap();
    for file in arr(&removed["files"]) {
        let id = st(&file["hash"]);
        if hex_id(id, 64)
            && !vals(&s["drafts"])
                .chain(arr(&s["sentMail"]))
                .any(|d| arr(&d["files"]).iter().any(|f| f["hash"] == id))
        {
            let _ = fs::remove_file(a.disk.home.join(path(id)));
        }
    }
}
pub(super) fn download(name: &str, data: Vec<u8>) -> Result<Response> {
    let name = percent_encoding::utf8_percent_encode(name, percent_encoding::NON_ALPHANUMERIC);
    Ok(Response::builder()
        .header(hdr::CONTENT_TYPE, "application/octet-stream")
        .header(
            hdr::CONTENT_DISPOSITION,
            format!("attachment; filename*=UTF-8''{name}"),
        )
        .body(Body::from(data))?)
}
pub(super) fn saved(a: &App, id: &str, index: &str) -> Result<Response> {
    let d = a.data();
    let draft = vals(&d["drafts"])
        .chain(arr(&d["sentMail"]))
        .find(|x| x["id"] == id)
        .context("draft")?;
    let file = arr(&draft["files"])
        .get(index.parse::<usize>()?)
        .context("file")?;
    download(st(&file["name"]), bytes(a, file)?)
}
fn mime(name: &str) -> ContentType {
    let mime = match name
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "pdf" => "application/pdf",
        "txt" => "text/plain",
        "csv" => "text/csv",
        "zip" => "application/zip",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        _ => "application/octet-stream",
    };
    ContentType::parse(mime).unwrap()
}
pub(super) fn build(a: &App, mut builder: MessageBuilder, d: &V, text: String) -> Result<Message> {
    let [to, cc, bcc] = recipients(d)?;
    ensure!(!to.is_empty() || !cc.is_empty() || !bcc.is_empty());
    for r in to.split(", ").filter(|s| !s.is_empty()) {
        builder = builder.to(r.parse::<Mailbox>()?);
    }
    for r in cc.split(", ").filter(|s| !s.is_empty()) {
        builder = builder.cc(r.parse::<Mailbox>()?);
    }
    // Lettre keeps Bcc in the SMTP envelope and removes the header.
    for r in bcc.split(", ").filter(|s| !s.is_empty()) {
        builder = builder.bcc(r.parse::<Mailbox>()?);
    }
    let files = arr(&d["files"]);
    let mut body = if let Some(html) = d["html"].as_str() {
        let alt = MultiPart::alternative_plain_html(text, html.to_owned());
        if files.is_empty() {
            return Ok(builder.multipart(alt)?);
        }
        MultiPart::mixed().multipart(alt)
    } else {
        if files.is_empty() {
            return Ok(builder.body(text)?);
        }
        MultiPart::mixed().singlepart(SinglePart::plain(text))
    };
    for f in files {
        let name = st(&f["name"]);
        body = body.singlepart(Attachment::new(name.to_owned()).body(bytes(a, f)?, mime(name)));
    }
    Ok(builder.multipart(body)?)
}

fn addresses(list: Option<mail_parser::AddressList<'_>>) -> String {
    list.into_iter()
        .flat_map(|l| l.mailboxes())
        .filter_map(|m| m.address())
        .filter(|s| valid(s))
        .take(100)
        .collect::<Vec<_>>()
        .join(", ")
}
pub(super) fn detail(m: &mail_parser::Message<'_>, partial: bool, preview: bool) -> V {
    let files=m.attachments().take(100).map(|p|json!({
        "name":filename(p.attachment_name().unwrap_or("attachment.bin")), "size":p.decoded_len()
    })).collect::<Vec<_>>();
    let html = m
        .html_body()
        .next()
        .filter(|p| p.is_content_type("text", "html"))
        .and_then(|_| m.body_html(0));
    let limit = if preview { 32768 } else { 1024 * 1024 };
    let mut result = json!({"to":addresses(m.to()),"cc":addresses(m.cc()),
        "reply":addresses(m.reply_to()),"files":files,
        "partial":partial || (preview && html.as_ref().is_some_and(|s|s.len()>limit)),
        "html":html.as_ref().filter(|s|s.len()<=limit)});
    if !preview {
        let text = m.body_text(0).unwrap_or_default();
        result["partial"] = json!(text.chars().count() > 512000);
        result["body"] = json!(cut(&text, 512000));
    }
    result
}
// The requested account, folder, UIDVALIDITY and UID must still describe the
// visible row. Never issue STORE or implicitly mark the message as read.
pub(super) async fn incoming(a: &App, i: &Input, account_id: &str, id: &str) -> Result<Response> {
    let acc = account(&a.data(), account_id)?;
    if acc["google"].is_string() {
        return gmail::incoming(a, &acc, i, id).await;
    }
    let sent = i.q("folder") == "sent";
    let uid = i.q("uid").parse::<u32>()?;
    let validity = i.q("validity").parse::<u32>()?;
    let mut session = login(a, &acc).await?;
    let folder = if !i.q("nameSpace").is_empty() {
        i.q("nameSpace").to_owned()
    } else if sent {
        folder_name(&mut session, true).await?
    } else {
        "INBOX".to_string()
    };
    ensure!(
        uid > 0
            && validity > 0
            && !folder.chars().any(char::is_control)
            && pages::row_key(&acc, &folder, sent, validity, uid) == id
    );
    let raw = raw_message(&mut session, &folder, validity, uid).await?;
    let m = mail_parser::MessageParser::default()
        .parse(&raw)
        .context("invalid message")?;
    if i.q("file").is_empty() {
        return reply(detail(&m, false, false));
    }
    let part = m
        .attachments()
        .nth(i.q("file").parse::<usize>()?)
        .context("missing file")?;
    let name = filename(part.attachment_name().unwrap_or("attachment.bin"));
    ensure!(i.q("name") == name);
    download(&name, part.decoded().into_owned())
}
pub(super) async fn raw_message(
    session: &mut Imap,
    folder: &str,
    validity: u32,
    uid: u32,
) -> Result<Vec<u8>> {
    ensure!(session.examine(folder).await?.uid_validity == Some(validity));
    let mut stream = session
        .uid_fetch(
            uid.to_string(),
            format!("(UID RFC822.SIZE BODY.PEEK[]<0.{}>)", MAX_MESSAGE + 1),
        )
        .await?;
    let row = stream.try_next().await?.context("message moved")?;
    ensure!(row.uid == Some(uid));
    while stream.try_next().await?.is_some() {}
    let raw = row.body().context("missing message")?;
    if raw.len() > MAX_MESSAGE || row.size.is_some_and(|s| s as usize > raw.len()) {
        return fail(
            413,
            "Couldn’t load the full message. Open messages over 36 MB with your provider.",
        );
    }
    Ok(raw.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recipient_list_is_checked_as_one_envelope() {
        let v =
            json!({"to":"a@example.org; b@example.org","cc":"c@example.org","bcc":"d@example.org"});
        assert_eq!(recipients(&v).unwrap()[0], "a@example.org, b@example.org");
        for bad in [
            "A@example.org",
            "broken",
            "x@example.org\r\nBcc: other@example.org",
        ] {
            let mut input = v.clone();
            input["cc"] = json!(bad);
            assert!(recipients(&input).is_err());
        }
        let many = (0..51)
            .map(|i| format!("user{i}@example.org"))
            .collect::<Vec<_>>()
            .join(",");
        assert!(recipients(&json!({"bcc":many})).is_err());
    }
    #[test]
    fn rich_text_is_rendered_from_supported_nodes_only() {
        let mut v = json!({"doc":{"type":"doc","content":[{"type":"paragraph","content":[
            {"type":"text","text":"<review>","marks":[{"type":"link","attrs":{"href":"https://example.org/notes?a=1&b=2"}}]}]}]}});
        let (text, html) = format_body(&v).unwrap();
        assert!(text.contains("https://example.org/notes?a=1&b=2"));
        assert!(st(&html).contains("&lt;review&gt;"));
        v["doc"]["content"][0]["content"][0]["marks"][0]["attrs"]["href"] =
            json!("javascript:alert(1)");
        assert!(format_body(&v).is_err());
        v["doc"]["content"][0]["type"] = json!("iframe");
        assert!(format_body(&v).is_err());
        assert_eq!(filename("../../unsafe\r\nfile.txt"), "unsafefile.txt");
    }
}
