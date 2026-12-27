//! Google desktop OAuth for a single-owner loopback dashboard (including SSH).
//! The browser sees the authorization URL only. Provider endpoints are constants,
//! never values from imported credentials or a model response.
use super::*;
use ring::{
    aead, digest,
    rand::{SecureRandom, SystemRandom},
};
use services::read_json;

const AUTH: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const API: &str = "https://gmail.googleapis.com/gmail/v1/users/me";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const REVOKE: &str = "https://oauth2.googleapis.com/revoke";
const READ: &str = "https://www.googleapis.com/auth/gmail.readonly";
const MODIFY: &str = "https://www.googleapis.com/auth/gmail.modify";

#[derive(Default)]
pub(crate) struct Session {
    pending: Option<Pending>,
    status: &'static str,
    error: &'static str,
}
struct Pending {
    state: String,
    verifier: String,
    redirect: String,
    client: V,
    expires: i64,
    expected: String,
    label: String,
    update: String,
    write: bool,
    ai: bool,
}
fn endpoint(path: &str) -> Result<String> {
    #[cfg(test)]
    if env::var_os("LOGIOS_TEST_FIXTURES").is_some() {
        return crate::tests::provider_url(&format!("google/{path}"));
    }
    Ok(path.to_string())
}
fn key(a: &App, create: bool) -> Result<aead::LessSafeKey> {
    let file = "gmail-key.json";
    let mut stored = a.disk.read(file)?;
    if create && stored.is_null() {
        stored = json!(random());
        a.disk.save(file, &stored)?;
    }
    let k = aead::UnboundKey::new(&aead::AES_256_GCM, &hex::decode(st(&stored))?)
        .map_err(|_| anyhow::anyhow!("key"))?;
    Ok(aead::LessSafeKey::new(k))
}
fn seal(a: &App, user: &str, value: &V) -> Result<String> {
    let mut nonce = [0u8; 12];
    SystemRandom::new()
        .fill(&mut nonce)
        .map_err(|_| anyhow::anyhow!("nonce"))?;
    let mut buf = serde_json::to_vec(value)?;
    key(a, true)?
        .seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(user.as_bytes()),
            &mut buf,
        )
        .map_err(|_| anyhow::anyhow!("seal"))?;
    Ok(B64.encode([nonce.as_slice(), buf.as_slice()].concat()))
}
fn open(a: &App, acc: &V) -> Result<V> {
    let mut buf = B64.decode(st(&acc["google"]))?;
    ensure!(buf.len() > 28);
    let (nonce, data) = buf.split_at_mut(12);
    let bytes = key(a, false)?
        .open_in_place(
            aead::Nonce::assume_unique_for_key(nonce.try_into()?),
            aead::Aad::from(st(&acc["user"]).as_bytes()),
            data,
        )
        .map_err(|_| anyhow::anyhow!("credential unavailable"))?;
    Ok(serde_json::from_slice(bytes)?)
}

pub(crate) async fn api(a: &App, i: &Input, op: &str) -> Result<Response> {
    let host = header(&i.h, "host");
    let port = a.login.lock().await.port;
    let available =
        chatgpt::allowed(a, host) && port.is_some_and(|p| host == format!("127.0.0.1:{p}"));
    let mut login = a.gmail.lock().await;
    if login.pending.as_ref().is_some_and(|p| p.expires <= now()) {
        *login = Session {
            status: "failed",
            error: "Sign-in expired. Start again.",
            ..Default::default()
        };
    }
    let d = a.data();
    let v = &i.data;
    let update = st(&v["updateId"]);
    let list = accounts(&d);
    let existing = list.iter().find(|x| account_id(x) == update);
    let reuse = existing
        .filter(|x| x["google"].is_string())
        .or_else(|| list.iter().find(|x| x["google"].is_string()));
    match (i.method.as_str(), op) {
        ("GET", "status") => {
            return reply(
                json!({"available":available,"configured":reuse.is_some(),"status":login.status,"error":login.error}),
            );
        }
        ("POST", "cancel") => {
            if login
                .pending
                .as_ref()
                .is_some_and(|p| equals(&p.state, st(&v["state"])))
            {
                *login = Session::default();
            }
            return ok();
        }
        ("POST", "start") if available => {}
        ("POST", "start") => {
            return fail(
                409,
                "Open this dashboard through the Logios Mac app to sign in.",
            );
        }
        _ => return missing(),
    }
    if !update.is_empty() {
        ensure!(existing.is_some_and(|x| x["host"] == "imap.gmail.com"));
    }
    let client = if let Some(installed) = v.get("installed").filter(|c| c.is_object()) {
        json!({"client_id":installed["client_id"],"client_secret":installed["client_secret"]})
    } else if let Some(acc) = reuse {
        open(a, acc)?["client"].clone()
    } else {
        return fail(422, "Choose Google’s Desktop app JSON first.");
    };
    let client_id = st(&client["client_id"]);
    if !matches_re(
        r"^[A-Za-z0-9_-]{4,200}\.apps\.googleusercontent\.com$",
        client_id,
    ) || !matches_re(r"^[A-Za-z0-9_-]{4,256}$", st(&client["client_secret"]))
    {
        return fail(422, "Choose the JSON for a Google Desktop app client.");
    }
    let expected = existing
        .map(|x| st(&x["user"]))
        .unwrap_or(st(&v["user"]))
        .trim()
        .to_owned();
    ensure!(expected.is_empty() || valid(&expected));
    let state = random();
    let verifier = random();
    let challenge = B64.encode(digest::digest(&digest::SHA256, verifier.as_bytes()));
    let redirect = format!("http://{host}/gmail/callback");
    let write = v["write"] == true;
    let mut url = Url::parse(AUTH)?;
    url.query_pairs_mut().extend_pairs([
        ("client_id", client_id),
        ("redirect_uri", &redirect),
        ("response_type", "code"),
        ("access_type", "offline"),
        ("prompt", "consent select_account"),
        ("scope", if write { MODIFY } else { READ }),
        ("state", &state),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
    ]);
    if !expected.is_empty() {
        url.query_pairs_mut().append_pair("login_hint", &expected);
    }
    let pending = Pending {
        state,
        verifier,
        redirect,
        client,
        expected,
        write,
        expires: now() + 600_000,
        label: cut(st(&v["label"]).trim(), 100),
        update: update.into(),
        ai: v["ai"] == true,
    };
    *login = Session {
        pending: Some(pending),
        status: "waiting",
        error: "",
    };
    reply(json!({"url":url.as_str()}))
}
async fn grant(a: &App, client: &V, params: &[(&str, &str)]) -> Result<V> {
    let mut form = Vec::from(params);
    form.extend([
        ("client_id", st(&client["client_id"])),
        ("client_secret", st(&client["client_secret"])),
    ]);
    let response = a.http.post(endpoint(TOKEN)?).form(&form).send().await?;
    let data = read_json(response).await?;
    ensure!(!st(&data["access_token"]).is_empty());
    Ok(data)
}
async fn finish(a: &App, p: Pending, code: &str) -> Result<()> {
    let grant = grant(
        a,
        &p.client,
        &[
            ("grant_type", "authorization_code"),
            ("code", code),
            ("redirect_uri", &p.redirect),
            ("code_verifier", &p.verifier),
        ],
    )
    .await?;
    let scope = if p.write { MODIFY } else { READ };
    ensure!(
        st(&grant["scope"])
            .split_ascii_whitespace()
            .any(|s| s == scope)
    );
    let refresh = st(&grant["refresh_token"]);
    ensure!(!refresh.is_empty());
    let token = st(&grant["access_token"]);
    let profile = read_json(
        a.http
            .get(endpoint(&format!("{API}/profile"))?)
            .bearer_auth(token)
            .send()
            .await?,
    )
    .await?;
    let user = st(&profile["emailAddress"]);
    ensure!(valid(user));
    if !p.expected.is_empty() && !user.eq_ignore_ascii_case(&p.expected) {
        return fail(
            409,
            "You chose a different Google account. Check the address and retry.",
        );
    }
    let blob = seal(a, user, &json!({"client":p.client,"refresh":refresh}))?;
    let mut acc = json!({"host":"imap.gmail.com","user":user,"label":if p.label.is_empty(){user}else{&p.label},"google":blob,"googleAI":p.ai});
    if p.write {
        acc["smtp"] = json!({"from":user,"gmail":true});
    }
    let id = account_id(&acc);
    a.edit(|s| {
        let mut list = accounts(s);
        if p.update.is_empty() {
            if list
                .iter()
                .any(|x| x["host"] == "imap.gmail.com" && user.eq_ignore_ascii_case(st(&x["user"])))
            {
                return fail(
                    409,
                    "This address is already connected. Choose Edit on that inbox to reconnect.",
                );
            }
            ensure!(list.len() < 20);
            list.push(acc);
        } else {
            ensure!(p.update == id);
            let old = list
                .iter_mut()
                .find(|x| account_id(x) == id)
                .context("inbox removed")?;
            *old = acc;
        }
        remove(&mut s["mailRules"], &id);
        s["accounts"] = json!(list);
        remove(&mut s["plugins"], "mail");
        s["digest"] = V::Null;
        Ok(())
    })?;
    remember(a, &blob, &grant).await;
    Ok(())
}
pub(crate) async fn callback(a: &App, host: &str, query: &str) -> Result<Response> {
    let mut session = a.gmail.lock().await;
    let values: HashMap<_, _> = url::form_urlencoded::parse(query.as_bytes())
        .into_owned()
        .collect();
    let Some(p) = session.pending.as_ref() else {
        return missing();
    };
    if p.expires <= now()
        || p.redirect != format!("http://{host}/gmail/callback")
        || !equals(&p.state, values.get("state").map_or("", String::as_str))
    {
        return fail(400, "Invalid or expired sign-in.");
    }
    let p = session.pending.take().unwrap();
    let result = if let Some(code) = values.get("code") {
        finish(a, p, code).await
    } else {
        fail(400, "Google sign-in cancelled or denied.")
    };
    let msg = match result {
        Ok(()) => {
            session.status = "connected";
            "Gmail connected. Return to Logios."
        }
        Err(e) => {
            session.status = "failed";
            session.error = match e.downcast_ref::<Problem>().map(|e| e.1.as_str()) {
                Some("Google sign-in cancelled or denied.") => {
                    "Google sign-in cancelled or denied."
                }
                Some(s) if s.starts_with("You chose") => {
                    "Wrong Google account. Choose the address you’re reconnecting."
                }
                Some(s) if s.starts_with("This address") => {
                    "Already connected. Choose Edit on that inbox to reconnect."
                }
                _ => {
                    "Check that the Gmail API is enabled and you granted the requested access. Then retry with your Desktop app JSON."
                }
            };
            "Gmail was not connected. Return to Logios for details."
        }
    };
    Ok(msg.into_response())
}
async fn remember(a: &App, blob: &str, grant: &V) {
    let ttl = grant["expires_in"].as_i64().unwrap_or(3600).clamp(60, 3600);
    let mut cache = a.gmail_tokens.lock().await;
    cache.retain(|_, (until, _)| *until > now());
    cache.insert(
        hash(blob),
        (now() + (ttl - 45) * 1000, st(&grant["access_token"]).into()),
    );
}
async fn token(a: &App, acc: &V) -> Result<String> {
    let blob = st(&acc["google"]);
    if let Some((_, t)) = a
        .gmail_tokens
        .lock()
        .await
        .get(&hash(blob))
        .filter(|(until, _)| *until > now())
    {
        return Ok(t.clone());
    }
    let saved = open(a, acc)?;
    let result = grant(
        a,
        &saved["client"],
        &[
            ("grant_type", "refresh_token"),
            ("refresh_token", st(&saved["refresh"])),
        ],
    )
    .await?;
    remember(a, blob, &result).await;
    Ok(st(&result["access_token"]).into())
}
pub(super) async fn disconnect(a: &App, acc: &V) -> bool {
    a.gmail_tokens
        .lock()
        .await
        .remove(&hash(st(&acc["google"])));
    let (Ok(saved), Ok(url)) = (open(a, acc), endpoint(REVOKE)) else {
        return false;
    };
    a.http
        .post(url)
        .form(&[("token", st(&saved["refresh"]))])
        .send()
        .await
        .is_ok_and(|r| r.status().is_success())
}

fn ident(s: &str) -> bool {
    matches_re(r"^[A-Za-z0-9_-]{1,2048}$", s)
}
async fn get(a: &App, t: &str, path: &str, query: &[(&str, &str)], limit: usize) -> Result<V> {
    let mut res = a
        .http
        .get(endpoint(&format!("{API}/{path}"))?)
        .query(query)
        .bearer_auth(t)
        .timeout(Duration::from_secs(30))
        .send()
        .await?;
    ensure!(res.status().is_success());
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await? {
        ensure!(bytes.len() + chunk.len() <= limit);
        bytes.extend(chunk);
    }
    Ok(serde_json::from_slice(&bytes)?)
}
fn decoded(s: &str) -> Result<Vec<u8>> {
    Ok(B64.decode(s.trim_end_matches('='))?)
}
fn parts<'a>(p: &'a V, out: &mut Vec<&'a V>) {
    if !arr(&p["parts"]).is_empty() {
        for sub in arr(&p["parts"]) {
            parts(sub, out);
        }
    } else {
        out.push(p);
    }
}
fn message_id(acc: &V, gid: &str, sent: bool) -> String {
    let key = hash(json!(["gmail", account_id(acc), gid]).to_string());
    format!("{}{}", if sent { "sent-" } else { "" }, &key[..32])
}
fn row(acc: &V, m: &V, sent: bool, preview: bool) -> Result<V> {
    let gid = st(&m["id"]);
    ensure!(ident(gid));
    let payload = &m["payload"];
    let mut head = String::new();
    for h in arr(&payload["headers"]) {
        let key = st(&h["name"]).to_ascii_lowercase();
        if matches!(
            key.as_str(),
            "from" | "to" | "cc" | "reply-to" | "message-id" | "subject"
        ) {
            head.push_str(&format!(
                "{key}: {}\r\n",
                st(&h["value"]).replace(['\r', '\n'], " ")
            ));
        }
    }
    head.push_str("\r\n");
    let msg = mail_parser::MessageParser::default()
        .parse(head.as_bytes())
        .context("headers")?;
    let sender = (if sent { msg.to() } else { msg.from() }).and_then(|v| v.first());
    let address = sender
        .as_ref()
        .and_then(|v| v.address())
        .unwrap_or_default();
    let from = sender.as_ref().and_then(|v| v.name()).unwrap_or(address);
    let at = st(&m["internalDate"]).parse::<u64>()?;
    let unread = arr(&m["labelIds"]).contains(&json!("UNREAD"));
    let mut chunks = vec![];
    parts(payload, &mut chunks);
    let mut text = String::new();
    let mut html = String::new();
    let mut files = vec![];
    for p in chunks {
        let name = st(&p["filename"]);
        let content = &p["body"];
        let typ = st(&p["mimeType"]);
        if name.is_empty()
            && matches!(typ, "text/plain" | "text/html")
            && content["data"].is_string()
        {
            let data = decoded(st(&content["data"]))?;
            let dest = if typ == "text/html" {
                &mut html
            } else {
                &mut text
            };
            dest.push_str(&String::from_utf8_lossy(&data));
        } else if content["data"].is_string() || content["attachmentId"].is_string() {
            files.push(json!({"name":content::filename(name),"size":content["size"]}));
        }
    }
    if text.is_empty() && !html.is_empty() {
        let raw = format!("Content-Type: text/html; charset=utf-8\r\n\r\n{html}");
        if let Some(msg) = mail_parser::MessageParser::default().parse(raw.as_bytes()) {
            text = msg.body_text(0).unwrap_or_default().into_owned();
        }
    }
    if text.is_empty() {
        text = html_escape::decode_html_entities(st(&m["snippet"])).into_owned();
    }
    let partial = preview && (html.len() > 32768 || text.len() > 32000);
    let mut result = json!({"id":message_id(acc,gid,sent),"gmailId":gid,"uid":at,"validity":1,
        "messageId":msg.message_id().map(|x|format!("<{x}>")),"unread":unread,"bucket":if unread{"needs"}else{"fyi"},
        "state":"open","address":address,"from":from,"receivedAt":at,"subject":msg.subject().unwrap_or("(no subject)"),
        "mailbox":acc["user"],"project":acc["label"],"summary":cut(&text,180),"brief":[],
        "body":cut(&text,if preview{32000}else{512000}),"partial":partial,"files":files,
        "html":(!partial&&!html.is_empty()&&html.len()<=1024*1024).then_some(html)
    });
    let meta = content::detail(&msg, false, true);
    for k in ["to", "cc", "reply"] {
        result[k] = meta[k].clone();
    }
    Ok(result)
}
async fn message(a: &App, t: &str, gid: &str) -> Result<V> {
    ensure!(ident(gid));
    let m = get(
        a,
        t,
        &format!("messages/{gid}"),
        &[("format", "full")],
        8 * 1024 * 1024,
    )
    .await?;
    ensure!(m["id"] == gid);
    Ok(m)
}
pub(super) async fn list(a: &App, acc: &V, offset: u32, sent: bool) -> Result<Vec<V>> {
    let token = token(a, acc).await?;
    let mut skip = offset;
    let mut page = String::new();
    ensure!(offset <= 50000);
    loop {
        let size = if skip == 0 { 25 } else { skip.min(500) };
        let mut query = vec![("labelIds", if sent { "SENT" } else { "INBOX" })];
        let count = size.to_string();
        query.push(("maxResults", &count));
        if !page.is_empty() {
            query.push(("pageToken", &page));
        }
        let result = get(a, &token, "messages", &query, 1024 * 1024).await?;
        let ids = arr(&result["messages"]);
        if skip == 0 {
            let mut rows = Vec::new();
            for batch in ids.chunks(4) {
                let mut tasks = Vec::new();
                for item in batch {
                    tasks.push(message(a, &token, st(&item["id"])));
                }
                for m in join_all(tasks).await {
                    rows.push(row(acc, &m?, sent, true)?);
                }
            }
            rows.sort_by_key(|r| std::cmp::Reverse(r["receivedAt"].as_u64()));
            return Ok(rows);
        }
        page = st(&result["nextPageToken"]).to_owned();
        if page.is_empty() || ids.is_empty() {
            return Ok(vec![]);
        }
        skip = skip.saturating_sub(ids.len() as u32);
    }
}
pub(super) async fn incoming(a: &App, acc: &V, i: &Input, id: &str) -> Result<Response> {
    let gid = i.q("gmailId");
    let sent = i.q("folder") == "sent";
    ensure!(message_id(acc, gid, sent) == id);
    let t = token(a, acc).await?;
    let m = message(a, &t, gid).await?;
    let detail = row(acc, &m, sent, false)?;
    if i.q("file").is_empty() {
        return reply(detail);
    }
    let n = i.q("file").parse::<usize>()?;
    let file = arr(&detail["files"]).get(n).context("file")?;
    ensure!(
        file["name"] == i.q("name") && file["size"].as_u64().is_some_and(|s| s <= 36 * 1024 * 1024)
    );
    let mut chunks = vec![];
    parts(&m["payload"], &mut chunks);
    let part = chunks
        .into_iter()
        .filter(|p| {
            let body = &p["body"];
            body["attachmentId"].is_string()
                || (body["data"].is_string()
                    && (!st(&p["filename"]).is_empty()
                        || !matches!(st(&p["mimeType"]), "text/html" | "text/plain")))
        })
        .nth(n)
        .context("part")?;
    let body = &part["body"];
    let data = if let Some(aid) = body["attachmentId"].as_str() {
        ensure!(ident(aid));
        get(
            a,
            &t,
            &format!("messages/{gid}/attachments/{aid}"),
            &[],
            49 * 1024 * 1024,
        )
        .await?
    } else {
        body.clone()
    };
    let bytes = decoded(st(&data["data"]))?;
    ensure!(file["size"] == bytes.len());
    content::download(i.q("name"), bytes)
}
pub(super) async fn trash(a: &App, acc: &V, v: &V) -> Result<Response> {
    let gid = st(&v["gmailId"]);
    ensure!(acc["smtp"]["gmail"] == true && v["id"] == message_id(acc, gid, false));
    let t = token(a, acc).await?;
    let m = message(a, &t, gid).await?;
    let r = row(acc, &m, false, true)?;
    if !arr(&m["labelIds"]).contains(&json!("INBOX"))
        || r["subject"] != v["subject"]
        || r["address"] != v["to"]
    {
        return fail(
            409,
            "Gmail message changed. Refresh the inbox and try again.",
        );
    }
    let url = endpoint(&format!("{API}/messages/{gid}/trash"))?;
    let result = read_json(a.http.post(url).bearer_auth(t).send().await?).await?;
    ensure!(result["id"] == gid);
    a.cache
        .lock()
        .await
        .remove(&format!("imap:{}", hash(acc.to_string())));
    ok()
}
pub(super) async fn send(a: &App, acc: &V, message: Message) -> Result<()> {
    ensure!(acc["smtp"]["gmail"] == true);
    let t = token(a, acc).await?;
    let data = json!({"raw":B64.encode(message.formatted())});
    let result = read_json(
        a.http
            .post(endpoint(&format!("{API}/messages/send"))?)
            .bearer_auth(t)
            .timeout(Duration::from_secs(60))
            .json(&data)
            .send()
            .await?,
    )
    .await?;
    ensure!(result["id"].is_string());
    Ok(())
}
